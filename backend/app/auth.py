from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from datetime import datetime, timedelta, timezone
import hashlib
import logging
import os
import re
import secrets
from . import crud, models
from .database import get_db
from .utils.jwt_handler import create_access_token
from .utils.password_utils import verify_stored_password, normalize_password_for_storage, is_bcrypt_hash
from .utils.auth_deps import get_current_user
from .utils.audit import log_action
from .utils.notifications import notify
from .utils.roles import ROLE_LABELS, SUPER_ADMIN, VIEWER, normalize_role
from .utils.email_service import APP_URL, send_password_reset_email, smtp_configured

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["Auth"])

MIN_PASSWORD_LENGTH = 6
PASSWORD_RESET_HOURS = 1
_USERNAME_RE = re.compile(r"^[A-Za-z0-9._-]{3,50}$")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _hash_reset_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _forgot_no_match() -> dict:
    """Generic reply when username/email do not match an account."""
    return {
        "matched": False,
        "delivery": "none",
        "message": (
            "We could not start a reset with that username and email. "
            "Check both fields, or ask a Super Admin to set your email / reset your password."
        ),
    }


class LoginRequest(BaseModel):
    username: str
    password: str


class SignupRequest(BaseModel):
    employee_name: str = Field(min_length=1, max_length=100)
    employee_username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)
    employee_email: str | None = Field(default=None, max_length=255)
    employee_designation: str | None = Field(default=None, max_length=50)
    # Optional / legacy — form no longer collects these; badge is auto-assigned when omitted.
    employee_badge_number: str | None = Field(default=None, max_length=20)
    employee_shift: str | None = Field(default=None, max_length=20)


class ForgotPasswordRequest(BaseModel):
    """Username + email must both match (works with or without SMTP)."""

    username: str = Field(min_length=1, max_length=50)
    email: str = Field(min_length=3, max_length=255)


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    new_password: str = Field(min_length=MIN_PASSWORD_LENGTH, max_length=128)


def _clean(value: str | None) -> str | None:
    value = (value or "").strip()
    return value or None


def _allocate_signup_badge(db: Session) -> str:
    """Unique placeholder badge (Super Admin can edit later)."""
    for _ in range(16):
        candidate = f"SG{secrets.token_hex(8)}"[:20]
        if not db.query(models.Employee).filter(models.Employee.employee_badge_number == candidate).first():
            return candidate
    raise HTTPException(status_code=500, detail="Could not allocate a badge number. Try again.")


def _next_employee_id(db: Session) -> int:
    current = db.query(func.max(models.Employee.employee_id)).scalar()
    return int(current or 0) + 1


def _resync_employee_id_sequence(db: Session) -> None:
    """Align the employees.employee_id sequence with MAX(employee_id)."""
    nxt = _next_employee_id(db)
    seq = db.execute(text("SELECT pg_get_serial_sequence('employees', 'employee_id')")).scalar()
    if not seq:
        return
    # is_called=false → next nextval() returns nxt
    db.execute(
        text("SELECT setval(cast(:seq as regclass), :nxt, false)"),
        {"seq": seq, "nxt": nxt},
    )


def _integrity_detail(exc: IntegrityError) -> str:
    return str(getattr(exc, "orig", None) or exc).lower()


def _constraint_hint(detail: str) -> str:
    """Short, safe snippet from a Postgres IntegrityError for the UI."""
    for marker in (
        "employees_pkey",
        "employee_username",
        "employee_badge",
        "employee_access_level",
        "check constraint",
        "unique constraint",
        "not-null",
        "foreign key",
    ):
        if marker in detail:
            return marker
    return "database constraint"


def _is_username_conflict(detail: str) -> bool:
    return "employee_username" in detail or "employees_employee_username" in detail


def _is_badge_conflict(detail: str) -> bool:
    return "employee_badge" in detail or "employees_employee_badge" in detail


def _is_pkey_conflict(detail: str) -> bool:
    return "employees_pkey" in detail or ("employee_id" in detail and "unique" in detail)


def _is_access_level_conflict(detail: str) -> bool:
    return "access_level" in detail or "check constraint" in detail


def _username_taken(db: Session, username: str) -> bool:
    return (
        db.query(models.Employee)
        .filter(func.lower(models.Employee.employee_username) == username.lower())
        .first()
        is not None
    )


@router.post("/signup", status_code=201)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    """Public self-registration. New accounts always start as Viewer until a Super Admin raises access."""
    name = _clean(payload.employee_name)
    username = _clean(payload.employee_username)
    email = _clean(payload.employee_email)
    designation = _clean(payload.employee_designation)
    shift = _clean(payload.employee_shift)

    if not (name and username):
        raise HTTPException(status_code=400, detail="Name and username are required")
    if not _USERNAME_RE.match(username):
        raise HTTPException(
            status_code=400,
            detail="Username must be 3–50 characters: letters, numbers, dot, underscore, or hyphen",
        )
    if len(payload.password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(status_code=400, detail=f"Password must be at least {MIN_PASSWORD_LENGTH} characters")

    if _username_taken(db, username):
        raise HTTPException(status_code=400, detail=f"Username '{username}' is already taken")

    try:
        password_hash = normalize_password_for_storage(payload.password)
    except Exception:
        logger.exception("Self-signup password hashing failed for %s", username)
        raise HTTPException(status_code=500, detail="Could not secure the password. Please try again.")

    # Heal a stuck ID sequence before the first insert (common after restores / manual SQL).
    try:
        _resync_employee_id_sequence(db)
        db.commit()
    except Exception:
        db.rollback()
        logger.exception("Self-signup: could not resync employee_id sequence before insert")

    emp = None
    last_error = None
    for attempt in range(3):
        emp = models.Employee(
            employee_name=name,
            employee_username=username,
            employee_badge_number=_allocate_signup_badge(db),
            employee_password=password_hash,
            employee_access_level=VIEWER,
            employee_email=email,
            employee_designation=designation,
            employee_shift=shift,
            employee_active=True,
            employee_must_change_password=False,
        )
        # After a pkey clash, set the id ourselves so we do not depend on the sequence.
        if attempt > 0:
            emp.employee_id = _next_employee_id(db)
        try:
            db.add(emp)
            db.flush()
            last_error = None
            break
        except IntegrityError as exc:
            db.rollback()
            last_error = exc
            detail = _integrity_detail(exc)
            logger.warning("Self-signup IntegrityError for %s (attempt %s): %s", username, attempt + 1, detail)
            if _is_username_conflict(detail) or _username_taken(db, username):
                raise HTTPException(status_code=400, detail=f"Username '{username}' is already taken")
            if _is_access_level_conflict(detail) and "access_level" in detail:
                raise HTTPException(
                    status_code=500,
                    detail=(
                        "Database rejected access level 'viewer'. "
                        "Ask an admin to allow viewer on employees.employee_access_level "
                        "(drop or update the CHECK constraint)."
                    ),
                )
            if _is_pkey_conflict(detail) or _is_badge_conflict(detail) or attempt < 2:
                try:
                    _resync_employee_id_sequence(db)
                    db.commit()
                except Exception:
                    db.rollback()
                continue
            break
        except Exception as exc:
            db.rollback()
            logger.exception("Self-signup failed while creating employee %s", username)
            raise HTTPException(
                status_code=500,
                detail=f"Could not create the account: {type(exc).__name__}. Please try again or contact an admin.",
            )

    if last_error is not None or emp is None or getattr(emp, "employee_id", None) is None:
        detail = _integrity_detail(last_error) if last_error else "unknown"
        hint = _constraint_hint(detail)
        logger.error("Self-signup gave up for %s: %s", username, detail)
        raise HTTPException(
            status_code=500,
            detail=(
                f"Could not create the account ({hint}). "
                "Try a different username, or ask an admin to run: "
                "SELECT setval(pg_get_serial_sequence('employees','employee_id'), "
                "(SELECT COALESCE(MAX(employee_id),1) FROM employees));"
            ),
        )

    log_action(
        db,
        None,
        "create",
        "user",
        emp.employee_id,
        f"Self-signup: {name} ({username}) as {ROLE_LABELS[VIEWER]}",
        {"source": "signup", "role": VIEWER},
    )

    try:
        super_admins = [
            admin.employee_id
            for admin in db.query(models.Employee).filter(models.Employee.employee_active.isnot(False)).all()
            if normalize_role(admin.employee_access_level) == SUPER_ADMIN
        ]
        for admin_id in super_admins:
            notify(
                db,
                admin_id,
                "signup",
                "New viewer signup",
                f"{name} ({username}) signed up with Viewer access. Change their access level in Super Admin → Users if needed.",
                "/dashboard/super-admin?tab=users",
            )
    except Exception:
        # Account should still succeed if bell notifications fail.
        logger.exception("Self-signup: could not notify Super Admins about %s", username)

    try:
        db.commit()
        db.refresh(emp)
    except IntegrityError as exc:
        db.rollback()
        detail = _integrity_detail(exc)
        logger.exception("Self-signup commit IntegrityError for %s: %s", username, detail)
        if _is_username_conflict(detail):
            raise HTTPException(status_code=400, detail=f"Username '{username}' is already taken")
        raise HTTPException(
            status_code=500,
            detail="Could not finish creating the account. Please try again with a different username.",
        )
    except Exception:
        db.rollback()
        logger.exception("Self-signup commit failed for %s", username)
        raise HTTPException(
            status_code=500,
            detail="Could not finish creating the account. Please try again.",
        )

    token = create_access_token(
        {
            "sub": emp.employee_username,
            "role": VIEWER,
            "employee_id": emp.employee_id,
        }
    )
    return {
        "message": "Account created. You have Viewer access until a Super Admin changes your role.",
        "access_token": token,
        "token_type": "bearer",
        "must_change_password": False,
        "role": VIEWER,
        "role_label": ROLE_LABELS[VIEWER],
    }


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    """Start a password reset when username + email both match an active account.

    With SMTP: email a one-time link.
    Without SMTP (or if send fails): return an on-screen continue path so the person can
    finish the reset in the browser — friendly for sites that do not run mail.
    """
    username = (payload.username or "").strip()
    email = (payload.email or "").strip()
    if not username:
        raise HTTPException(status_code=400, detail="Enter your username")
    if not email or not _EMAIL_RE.match(email):
        raise HTTPException(status_code=400, detail="Enter a valid email address")

    employee = (
        db.query(models.Employee)
        .filter(
            func.lower(models.Employee.employee_username) == username.lower(),
            models.Employee.employee_active.isnot(False),
        )
        .first()
    )
    stored_email = (employee.employee_email or "").strip() if employee else ""
    if not employee or not stored_email or stored_email.lower() != email.lower():
        return _forgot_no_match()

    raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_reset_token(raw_token)
    now = datetime.now(timezone.utc)

    # Invalidate unused tokens for this person so only the latest request works.
    db.query(models.PasswordResetToken).filter(
        models.PasswordResetToken.employee_id == employee.employee_id,
        models.PasswordResetToken.used_at.is_(None),
    ).update({models.PasswordResetToken.used_at: now}, synchronize_session=False)

    db.add(
        models.PasswordResetToken(
            employee_id=employee.employee_id,
            token_hash=token_hash,
            expires_at=now + timedelta(hours=PASSWORD_RESET_HOURS),
        )
    )
    db.commit()

    reset_path = f"/reset-password?token={raw_token}"
    app_base = (APP_URL or os.getenv("MMIS_APP_URL", "") or "").rstrip("/")
    if not app_base:
        origin = (request.headers.get("origin") or "").strip().rstrip("/")
        if origin.startswith("http://") or origin.startswith("https://"):
            app_base = origin
    reset_url = f"{app_base}{reset_path}" if app_base else reset_path

    sent = False
    if smtp_configured():
        sent = send_password_reset_email(
            stored_email,
            employee.employee_name or employee.employee_username,
            reset_url if app_base else reset_path,
        )

    # Tell Super Admins in-app so they can help if the person is stuck.
    try:
        for admin in db.query(models.Employee).filter(models.Employee.employee_active.isnot(False)).all():
            if normalize_role(admin.employee_access_level) != SUPER_ADMIN:
                continue
            notify(
                db,
                admin.employee_id,
                "password_reset",
                "Password reset requested",
                f"{employee.employee_name} ({employee.employee_username}) started a password reset"
                + (" — email sent." if sent else " — continuing on screen (no SMTP)."),
                "/dashboard/super-admin?tab=users",
            )
    except Exception:
        logger.exception("Could not notify Super Admins about password reset for %s", username)

    log_action(
        db,
        None,
        "password_reset_request",
        "user",
        employee.employee_id,
        f"Password reset requested for {employee.employee_username}",
        {"email": stored_email, "email_sent": bool(sent), "onscreen": not sent},
    )
    db.commit()

    if sent:
        return {
            "matched": True,
            "delivery": "email",
            "message": (
                "We sent a reset link to your email. Check your inbox and spam folder. "
                "The link expires in 1 hour."
            ),
        }

    # No SMTP (or send failed): let them continue in the browser with the one-time link.
    return {
        "matched": True,
        "delivery": "onscreen",
        "reset_path": reset_path,
        "message": (
            "Email sending is not set up on this server, so you can continue here. "
            "Your reset link expires in 1 hour and works only once."
        ),
    }


@router.post("/reset-password")
def reset_password_with_token(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    """Set a new password using the one-time token from the email link."""
    raw = (payload.token or "").strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Reset link is missing or invalid")
    if len(payload.new_password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Password must be at least {MIN_PASSWORD_LENGTH} characters",
        )

    token_hash = _hash_reset_token(raw)
    now = datetime.now(timezone.utc)
    row = (
        db.query(models.PasswordResetToken)
        .filter(models.PasswordResetToken.token_hash == token_hash)
        .first()
    )
    if not row or row.used_at is not None:
        raise HTTPException(status_code=400, detail="This reset link is invalid or already used")
    expires = row.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if expires < now:
        raise HTTPException(status_code=400, detail="This reset link has expired. Request a new one.")

    employee = db.query(models.Employee).filter(models.Employee.employee_id == row.employee_id).first()
    if not employee or employee.employee_active is False:
        raise HTTPException(status_code=400, detail="This reset link is invalid or already used")

    try:
        employee.employee_password = normalize_password_for_storage(payload.new_password)
    except Exception:
        logger.exception("Password hashing failed during reset for employee_id=%s", employee.employee_id)
        raise HTTPException(status_code=500, detail="Could not save the new password. Try again.")

    employee.employee_must_change_password = False
    row.used_at = now
    # Burn any other unused tokens for this account.
    db.query(models.PasswordResetToken).filter(
        models.PasswordResetToken.employee_id == employee.employee_id,
        models.PasswordResetToken.used_at.is_(None),
        models.PasswordResetToken.token_id != row.token_id,
    ).update({models.PasswordResetToken.used_at: now}, synchronize_session=False)

    log_action(
        db,
        None,
        "password_reset",
        "user",
        employee.employee_id,
        f"Password reset via email link for {employee.employee_username}",
        {"method": "forgot_password"},
    )
    db.commit()
    return {"message": "Password updated. You can sign in with your new password."}


@router.post("/login")
def login(credentials: LoginRequest, db: Session = Depends(get_db)):
    """Employee login using JSON data (not form-encoded)."""
    username = (credentials.username or "").strip()
    if not username or not credentials.password:
        raise HTTPException(status_code=401, detail="Invalid username or password")

    user = crud.get_employee_by_username(db, username)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid username or password")

    try:
        password_ok = verify_stored_password(credentials.password, user.employee_password)
    except Exception:
        logger.exception("Password verification failed for user %s", username)
        raise HTTPException(status_code=500, detail="Login temporarily unavailable. Contact your admin.")

    if not password_ok:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    if user.employee_active is False:
        raise HTTPException(status_code=403, detail="This account is deactivated. Contact your Super Admin.")

    # Upgrade legacy plain-text passwords to bcrypt on successful login
    if not is_bcrypt_hash(user.employee_password):
        user.employee_password = normalize_password_for_storage(credentials.password)
        db.commit()

    must_change = bool(user.employee_must_change_password)
    claims = {
        "sub": user.employee_username,
        "role": normalize_role(user.employee_access_level),
        "employee_id": user.employee_id,
    }
    if must_change:
        claims["pwd_change"] = True
    token = create_access_token(claims)

    return {"access_token": token, "token_type": "bearer", "must_change_password": must_change}


@router.get("/me")
def get_current_session(request: Request, db: Session = Depends(get_db)):
    """Validate the bearer token and return the signed-in employee."""
    payload = get_current_user(request)
    employee_id = payload.get("employee_id")
    if not employee_id:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    employee = db.query(models.Employee).filter(models.Employee.employee_id == employee_id).first()
    if not employee:
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    return {
        "employee_id": employee.employee_id,
        "employee_name": employee.employee_name,
        "role": payload["role"],
        "must_change_password": bool(employee.employee_must_change_password),
    }
