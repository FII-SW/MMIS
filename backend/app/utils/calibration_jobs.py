"""Scheduled calibration reminder: one weekly digest to admins."""
import logging
from datetime import date

from .. import models
from .app_settings import setting_enabled, setting_int
from .email_service import send_list_email
from .notifications import notify
from .roles import is_admin

logger = logging.getLogger(__name__)

CALIBRATION_LINK = "/dashboard/calibration"
MAX_LISTED = 10


def _us(d: date) -> str:
    return f"{d.month}/{d.day}/{d.year}"


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def collect_calibration_attention(db, today: date | None = None, window_days: int = 30):
    """(overdue, failed, due_soon, never) lists. Never-calibrated assets have no record."""
    from ..models_calibration import CalibrationAsset
    from ..routes.calibration import _latest, _sync_keysight_assets

    _sync_keysight_assets(db)
    today = today or date.today()
    overdue, failed, due_soon, never = [], [], [], []
    for asset in db.query(CalibrationAsset).filter(CalibrationAsset.active.is_(True)).all():
        latest = _latest(asset)
        if latest is None:
            never.append((asset, None, None))
            continue
        days = (latest.next_due_date - today).days
        if latest.result == "failed":
            failed.append((asset, latest, days))
        elif days < 0:
            overdue.append((asset, latest, days))
        elif days <= window_days:
            due_soon.append((asset, latest, days))
    for bucket in (overdue, failed, due_soon):
        bucket.sort(key=lambda t: t[2])
    never.sort(key=lambda t: t[0].asset_name)
    return overdue, failed, due_soon, never


def _line(asset, record, days: int, failed: bool) -> str:
    if failed:
        return f"{asset.asset_name} — FAILED calibration on {_us(record.calibration_date)}"
    if days < 0:
        return f"{asset.asset_name} — {_plural(-days, 'day')} overdue (was due {_us(record.next_due_date)})"
    if days == 0:
        return f"{asset.asset_name} — due today"
    return f"{asset.asset_name} — due in {_plural(days, 'day')} ({_us(record.next_due_date)})"


def _trim(lines: list[str]) -> list[str]:
    if len(lines) <= MAX_LISTED:
        return lines
    return lines[:MAX_LISTED] + [f"…and {len(lines) - MAX_LISTED} more"]


def send_calibration_reminders(db, today: date | None = None) -> int:
    """Tell every admin about overdue / failed / soon-due calibrations. Returns people notified."""
    if not setting_enabled(db, "calibration_reminders"):
        logger.info("[CALIBRATION] Weekly reminders are turned off.")
        return 0
    window = setting_int(db, "calibration_reminder_days")
    overdue, failed, due_soon, never = collect_calibration_attention(db, today, window)
    if not (overdue or failed or due_soon or never):
        logger.info("[CALIBRATION] Nothing needs attention.")
        return 0

    parts = [
        text
        for text in (
            overdue and f"{len(overdue)} overdue",
            failed and f"{len(failed)} failed",
            due_soon and f"{len(due_soon)} due within {window} days",
            never and f"{len(never)} never calibrated",
        )
        if text
    ]
    title = f"Calibration: {', '.join(parts)}"
    lines = (
        [_line(a, r, d, False) for a, r, d in overdue]
        + [_line(a, r, d, True) for a, r, d in failed]
        + [_line(a, r, d, False) for a, r, d in due_soon]
        + [f"{asset.asset_name} — never calibrated" for asset, _record, _days in never]
    )
    message = f"{'; '.join(_trim(lines))}. Open Calibration to schedule or record them."
    email_on = setting_enabled(db, "calibration_reminder_emails")

    sent = 0
    admins = db.query(models.Employee).filter(models.Employee.employee_active.isnot(False)).all()
    for person in admins:
        if not is_admin(person.employee_access_level):
            continue
        notify(db, person.employee_id, "calibration_due", title, message, CALIBRATION_LINK)
        if email_on and person.employee_email:
            send_list_email(
                person.employee_email,
                person.employee_name,
                title,
                "These calibrations need attention:",
                lines,
                CALIBRATION_LINK,
            )
        sent += 1
    db.commit()
    logger.info("[CALIBRATION] Weekly reminder sent to %s admins.", sent)
    return sent
