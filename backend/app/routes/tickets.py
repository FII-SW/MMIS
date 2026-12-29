"""Tickets, assignment, point KPI, and simple analysis."""
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..utils.audit import log_action
from ..utils.auth_deps import employee_id_from_token, get_current_user
from ..utils.notifications import notify
from ..utils.roles import can_edit, is_admin

router = APIRouter(prefix="/tickets", tags=["Tickets"])

TYPES = ("bug", "task", "request", "pm", "inventory", "other")
PRIORITIES = ("low", "medium", "high", "critical")
STATUSES = ("open", "in_progress", "resolved", "closed", "cancelled")
OPEN_STATUSES = ("open", "in_progress")
PRIORITY_POINTS = {"low": 5, "medium": 10, "high": 15, "critical": 25}
ON_TIME_BONUS = 5
REOPEN_PENALTY = -5
POINT_RULES = [
    "Low 5, Medium 10, High 15, Critical 25 points when the assignee resolves the ticket.",
    "Resolving on or before the due date adds 5 points. A ticket with no due date counts as on time.",
    "Reopening a resolved ticket takes 5 points back from the person who resolved it.",
    "Cancelled tickets earn no points.",
    "A completed PM creates a closed PM ticket and awards 5 points.",
    "Voiding that PM takes those points back.",
]


def _now():
    return datetime.now(timezone.utc)


def _aware(value):
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _parse_due(raw):
    if raw in (None, ""):
        return None
    text = str(raw).strip()
    try:
        if len(text) == 10:
            day = datetime.strptime(text, "%Y-%m-%d")
            return day.replace(hour=23, minute=59, second=59, tzinfo=timezone.utc)
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Due date must be YYYY-MM-DD") from exc
    return _aware(parsed)


def _employee_map(db: Session, ids: set[int]) -> dict[int, models.Employee]:
    if not ids:
        return {}
    rows = db.query(models.Employee).filter(models.Employee.employee_id.in_(ids)).all()
    return {row.employee_id: row for row in rows}


def _name(people: dict, employee_id):
    person = people.get(employee_id) if employee_id else None
    return person.employee_name if person else None


def _serialize(ticket: models.Ticket, people: dict, fixture_name: str | None = None) -> dict:
    return {
        "ticket_id": ticket.ticket_id,
        "title": ticket.title,
        "description": ticket.description,
        "ticket_type": ticket.ticket_type,
        "priority": ticket.priority,
        "status": ticket.status,
        "project_name": ticket.project_name,
        "test_area": ticket.test_area,
        "fixture_id": ticket.fixture_id,
        "fixture_name": fixture_name,
        "pm_id": ticket.pm_id,
        "opened_by_employee_id": ticket.opened_by_employee_id,
        "opened_by_name": _name(people, ticket.opened_by_employee_id),
        "assigned_to_employee_id": ticket.assigned_to_employee_id,
        "assigned_to_name": _name(people, ticket.assigned_to_employee_id),
        "due_at": ticket.due_at,
        "resolution_note": ticket.resolution_note,
        "resolved_at": ticket.resolved_at,
        "resolved_by_employee_id": ticket.resolved_by_employee_id,
        "resolved_by_name": _name(people, ticket.resolved_by_employee_id),
        "closed_at": ticket.closed_at,
        "created_at": ticket.created_at,
        "updated_at": ticket.updated_at,
        "overdue": bool(
            ticket.status in OPEN_STATUSES and ticket.due_at and _aware(ticket.due_at) < _now()
        ),
    }


def _ticket_or_404(db: Session, ticket_id: int) -> models.Ticket:
    ticket = db.query(models.Ticket).filter(models.Ticket.ticket_id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")
    return ticket


def _people_for(db: Session, tickets: list[models.Ticket]) -> dict:
    ids = set()
    for ticket in tickets:
        ids.update(
            value
            for value in (
                ticket.opened_by_employee_id,
                ticket.assigned_to_employee_id,
                ticket.resolved_by_employee_id,
            )
            if value
        )
    return _employee_map(db, ids)


def _fixture_names(db: Session, tickets: list[models.Ticket]) -> dict[int, str]:
    ids = {ticket.fixture_id for ticket in tickets if ticket.fixture_id}
    if not ids:
        return {}
    rows = db.query(models.Fixture).filter(models.Fixture.fixture_id.in_(ids)).all()
    return {row.fixture_id: row.fixture_name for row in rows}


def _link(ticket_id: int) -> str:
    return f"/dashboard/tickets?ticket={ticket_id}"


def _person_name(db: Session, employee_id) -> str:
    if not employee_id:
        return "Unassigned"
    person = db.query(models.Employee).filter(models.Employee.employee_id == employee_id).first()
    return person.employee_name if person else "Unknown"


def _add_event(db: Session, ticket_id: int, employee_id, kind: str, message: str, from_id=None, to_id=None):
    db.add(
        models.TicketEvent(
            ticket_id=ticket_id,
            employee_id=employee_id,
            kind=kind,
            message=message[:500],
            from_employee_id=from_id,
            to_employee_id=to_id,
        )
    )


def _add_comment(db: Session, ticket_id: int, employee_id: int, body: str, kind: str = "comment"):
    db.add(
        models.TicketComment(
            ticket_id=ticket_id,
            employee_id=employee_id,
            body=body[:4000],
            comment_kind=kind,
        )
    )


def _notify_people(db: Session, ticket: models.Ticket, actor_id: int, kind: str, title: str, message: str):
    targets = {ticket.opened_by_employee_id, ticket.assigned_to_employee_id}
    targets.discard(None)
    targets.discard(actor_id)
    for employee_id in targets:
        notify(db, employee_id, kind, title, message, _link(ticket.ticket_id))


def _award_resolve(db: Session, ticket: models.Ticket, employee_id: int):
    points = PRIORITY_POINTS.get(ticket.priority, 10)
    due = _aware(ticket.due_at)
    on_time = due is None or _aware(ticket.resolved_at) <= due
    if on_time:
        points += ON_TIME_BONUS
    reason = (
        f"Resolved {ticket.priority} ticket on time"
        if on_time
        else f"Resolved {ticket.priority} ticket late"
    )
    db.add(
        models.TicketPointEvent(
            ticket_id=ticket.ticket_id,
            employee_id=employee_id,
            points=points,
            reason=reason,
        )
    )
    return points


def _penalize_reopen(db: Session, ticket: models.Ticket):
    last = (
        db.query(models.TicketPointEvent)
        .filter(models.TicketPointEvent.ticket_id == ticket.ticket_id)
        .order_by(models.TicketPointEvent.event_id.desc())
        .first()
    )
    if not last or last.points <= 0:
        return
    db.add(
        models.TicketPointEvent(
            ticket_id=ticket.ticket_id,
            employee_id=last.employee_id,
            points=REOPEN_PENALTY,
            reason="Ticket reopened",
        )
    )


@router.get("/rules")
def ticket_rules(request: Request):
    get_current_user(request)
    return {
        "priority_points": PRIORITY_POINTS,
        "on_time_bonus": ON_TIME_BONUS,
        "reopen_penalty": REOPEN_PENALTY,
        "rules": POINT_RULES,
    }


@router.get("/people")
def ticket_people(request: Request, db: Session = Depends(get_db)):
    get_current_user(request)
    rows = (
        db.query(models.Employee)
        .filter(models.Employee.employee_active.isnot(False))
        .order_by(models.Employee.employee_name)
        .all()
    )
    return [
        {
            "employee_id": row.employee_id,
            "employee_name": row.employee_name,
            "employee_username": row.employee_username,
        }
        for row in rows
    ]


@router.get("/summary")
def ticket_summary(request: Request, db: Session = Depends(get_db)):
    user = get_current_user(request)
    employee_id = employee_id_from_token(user)
    open_count = (
        db.query(func.count(models.Ticket.ticket_id))
        .filter(models.Ticket.status.in_(OPEN_STATUSES))
        .scalar()
        or 0
    )
    critical = (
        db.query(func.count(models.Ticket.ticket_id))
        .filter(models.Ticket.status.in_(OPEN_STATUSES), models.Ticket.priority == "critical")
        .scalar()
        or 0
    )
    mine = (
        db.query(func.count(models.Ticket.ticket_id))
        .filter(
            models.Ticket.status.in_(OPEN_STATUSES),
            models.Ticket.assigned_to_employee_id == employee_id,
        )
        .scalar()
        or 0
    )
    return {"open": open_count, "critical": critical, "assigned_to_me": mine}


@router.get("/")
def list_tickets(
    request: Request,
    status: str | None = None,
    ticket_type: str | None = None,
    priority: str | None = None,
    mine: bool = False,
    fixture_id: int | None = None,
    include_pm_completions: bool = False,
    q: str | None = Query(None),
    db: Session = Depends(get_db),
):
    user = get_current_user(request)
    employee_id = employee_id_from_token(user)
    query = db.query(models.Ticket)
    if status and status != "all":
        if status not in STATUSES:
            raise HTTPException(status_code=400, detail="Unknown status")
        query = query.filter(models.Ticket.status == status)
    if ticket_type:
        if ticket_type not in TYPES:
            raise HTTPException(status_code=400, detail="Unknown ticket type")
        query = query.filter(models.Ticket.ticket_type == ticket_type)
    if priority:
        if priority not in PRIORITIES:
            raise HTTPException(status_code=400, detail="Unknown priority")
        query = query.filter(models.Ticket.priority == priority)
    if mine:
        query = query.filter(
            (models.Ticket.assigned_to_employee_id == employee_id)
            | (models.Ticket.opened_by_employee_id == employee_id)
        )
    if fixture_id:
        query = query.filter(models.Ticket.fixture_id == fixture_id)
    show_pm_completions = include_pm_completions or mine or ticket_type == "pm" or bool(q and q.strip())
    if not show_pm_completions:
        query = query.filter(models.Ticket.pm_id.is_(None))
    if q and q.strip():
        text = q.strip()
        from ..utils.fixture_search import fixture_search_filter
        from ..utils.text_search import columns_match_query

        clauses = []
        text_match = columns_match_query(text, models.Ticket.title, models.Ticket.description)
        if text_match is not None:
            clauses.append(text_match)
        number = text[2:] if text.lower().startswith("t-") else text
        if number.isdigit():
            clauses.append(models.Ticket.ticket_id == int(number))
        fixture_match = fixture_search_filter(text, models.Fixture)
        if fixture_match is not None:
            fixture_ids = [
                row.fixture_id
                for row in db.query(models.Fixture.fixture_id).filter(fixture_match).all()
            ]
            if fixture_ids:
                clauses.append(models.Ticket.fixture_id.in_(fixture_ids))
        if clauses:
            query = query.filter(or_(*clauses))
    tickets = query.order_by(models.Ticket.created_at.desc()).limit(2000 if show_pm_completions else 500).all()
    people = _people_for(db, tickets)
    fixtures = _fixture_names(db, tickets)
    return [_serialize(ticket, people, fixtures.get(ticket.fixture_id)) for ticket in tickets]


@router.post("/", status_code=201)
def create_ticket(request: Request, data: dict, db: Session = Depends(get_db)):
    user = get_current_user(request)
    employee_id = employee_id_from_token(user)
    title = str(data.get("title") or "").strip()
    if len(title) < 3:
        raise HTTPException(status_code=400, detail="Title must be at least 3 characters")
    ticket_type = str(data.get("ticket_type") or "task").strip().lower()
    priority = str(data.get("priority") or "medium").strip().lower()
    if ticket_type not in TYPES:
        raise HTTPException(status_code=400, detail="Unknown ticket type")
    if priority not in PRIORITIES:
        raise HTTPException(status_code=400, detail="Unknown priority")

    assigned_to = data.get("assigned_to_employee_id")
    if assigned_to in ("", None):
        assigned_to = None
    else:
        if not can_edit(user.get("role")):
            raise HTTPException(status_code=403, detail="View-only accounts can open a ticket, but cannot assign it")
        assigned_to = int(assigned_to)
        person = db.query(models.Employee).filter(models.Employee.employee_id == assigned_to).first()
        if not person or person.employee_active is False:
            raise HTTPException(status_code=400, detail="Assignee not found")

    fixture_id = data.get("fixture_id") or None
    fixture = None
    if fixture_id:
        fixture_id = int(fixture_id)
        fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == fixture_id).first()
        if not fixture:
            raise HTTPException(status_code=400, detail="Fixture not found")

    project_name = str(data.get("project_name") or "").strip() or (fixture.project_name if fixture else None)
    test_area = str(data.get("test_area") or "").strip() or (fixture.test_area if fixture else None)

    ticket = models.Ticket(
        title=title[:200],
        description=str(data.get("description") or "").strip() or None,
        ticket_type=ticket_type,
        priority=priority,
        status="open",
        project_name=project_name,
        test_area=test_area,
        fixture_id=fixture_id,
        opened_by_employee_id=employee_id,
        assigned_to_employee_id=assigned_to,
        due_at=_parse_due(data.get("due_at")),
    )
    db.add(ticket)
    db.flush()
    _add_event(db, ticket.ticket_id, employee_id, "opened", f"Opened T-{ticket.ticket_id}")
    if assigned_to:
        _add_event(
            db,
            ticket.ticket_id,
            employee_id,
            "assigned",
            f"Assigned to {_person_name(db, assigned_to)}",
            to_id=assigned_to,
        )
    if assigned_to and assigned_to != employee_id:
        notify(
            db,
            assigned_to,
            "ticket_assigned",
            f"Ticket T-{ticket.ticket_id} assigned to you",
            ticket.title,
            _link(ticket.ticket_id),
        )
    log_action(db, user, "ticket_open", "ticket", ticket.ticket_id, f"Opened ticket T-{ticket.ticket_id}: {ticket.title}")
    db.commit()
    db.refresh(ticket)
    people = _people_for(db, [ticket])
    return _serialize(ticket, people)


@router.get("/kpi")
def ticket_kpi(request: Request, db: Session = Depends(get_db)):
    user = get_current_user(request)
    employee_id = employee_id_from_token(user)
    month_start = _now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    point_rows = (
        db.query(
            models.TicketPointEvent.employee_id,
            func.coalesce(func.sum(models.TicketPointEvent.points), 0),
        )
        .group_by(models.TicketPointEvent.employee_id)
        .all()
    )
    month_rows = (
        db.query(
            models.TicketPointEvent.employee_id,
            func.coalesce(func.sum(models.TicketPointEvent.points), 0),
        )
        .filter(models.TicketPointEvent.created_at >= month_start)
        .group_by(models.TicketPointEvent.employee_id)
        .all()
    )
    resolved_rows = (
        db.query(models.Ticket.resolved_by_employee_id, func.count(models.Ticket.ticket_id))
        .filter(models.Ticket.resolved_by_employee_id.isnot(None), models.Ticket.status != "cancelled")
        .group_by(models.Ticket.resolved_by_employee_id)
        .all()
    )
    open_rows = (
        db.query(models.Ticket.assigned_to_employee_id, func.count(models.Ticket.ticket_id))
        .filter(models.Ticket.status.in_(OPEN_STATUSES), models.Ticket.assigned_to_employee_id.isnot(None))
        .group_by(models.Ticket.assigned_to_employee_id)
        .all()
    )

    totals = {employee_id_: int(points) for employee_id_, points in point_rows}
    month = {employee_id_: int(points) for employee_id_, points in month_rows}
    resolved = {employee_id_: int(count) for employee_id_, count in resolved_rows}
    open_assigned = {employee_id_: int(count) for employee_id_, count in open_rows}
    ids = set(totals) | set(month) | set(resolved) | set(open_assigned) | {employee_id}
    people = _employee_map(db, ids)

    resolved_tickets = (
        db.query(models.Ticket)
        .filter(models.Ticket.resolved_at.isnot(None), models.Ticket.resolved_by_employee_id.isnot(None))
        .all()
    )
    hours_by_person: dict[int, list[float]] = {}
    for ticket in resolved_tickets:
        start = _aware(ticket.created_at)
        end = _aware(ticket.resolved_at)
        if not start or not end:
            continue
        hours_by_person.setdefault(ticket.resolved_by_employee_id, []).append(
            max(0, (end - start).total_seconds() / 3600)
        )

    board = []
    for person_id in ids:
        person = people.get(person_id)
        if not person:
            continue
        hours = hours_by_person.get(person_id) or []
        board.append(
            {
                "employee_id": person_id,
                "employee_name": person.employee_name,
                "points_month": month.get(person_id, 0),
                "points_total": totals.get(person_id, 0),
                "resolved": resolved.get(person_id, 0),
                "open_assigned": open_assigned.get(person_id, 0),
                "avg_resolve_hours": round(sum(hours) / len(hours), 1) if hours else None,
            }
        )
    board.sort(key=lambda row: (-row["points_month"], -row["points_total"], row["employee_name"]))
    me = next((row for row in board if row["employee_id"] == employee_id), None)
    return {"me": me, "leaderboard": board, "rules": POINT_RULES, "month_start": month_start}


@router.get("/analysis")
def ticket_analysis(request: Request, db: Session = Depends(get_db)):
    get_current_user(request)
    tickets = db.query(models.Ticket).filter(models.Ticket.pm_id.is_(None)).all()
    by_status = {status: 0 for status in STATUSES}
    by_type = {kind: 0 for kind in TYPES}
    by_priority = {level: 0 for level in PRIORITIES}
    overdue = 0
    resolve_hours = []
    now = _now()
    for ticket in tickets:
        by_status[ticket.status] = by_status.get(ticket.status, 0) + 1
        by_type[ticket.ticket_type] = by_type.get(ticket.ticket_type, 0) + 1
        by_priority[ticket.priority] = by_priority.get(ticket.priority, 0) + 1
        if ticket.status in OPEN_STATUSES and ticket.due_at and _aware(ticket.due_at) < now:
            overdue += 1
        if ticket.resolved_at and ticket.created_at:
            resolve_hours.append(
                max(0, (_aware(ticket.resolved_at) - _aware(ticket.created_at)).total_seconds() / 3600)
            )

    weeks = []
    start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    for offset in range(7, -1, -1):
        week_start = start - timedelta(weeks=offset)
        week_end = week_start + timedelta(weeks=1)
        opened = sum(1 for ticket in tickets if ticket.created_at and week_start <= _aware(ticket.created_at) < week_end)
        closed = sum(
            1
            for ticket in tickets
            if ticket.resolved_at and week_start <= _aware(ticket.resolved_at) < week_end
        )
        weeks.append(
            {
                "week_start": week_start.date().isoformat(),
                "opened": opened,
                "resolved": closed,
            }
        )

    return {
        "total": len(tickets),
        "overdue": overdue,
        "avg_resolve_hours": round(sum(resolve_hours) / len(resolve_hours), 1) if resolve_hours else None,
        "by_status": by_status,
        "by_type": by_type,
        "by_priority": by_priority,
        "weeks": weeks,
    }


@router.get("/files/{file_id}")
def download_ticket_file(file_id: int, request: Request, db: Session = Depends(get_db)):
    get_current_user(request)
    row = db.query(models.TicketFile).filter(models.TicketFile.file_id == file_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Proof file not found")
    path = _ticket_upload_dir() / row.stored_name
    if not path.exists():
        raise HTTPException(status_code=404, detail="Proof file is missing")
    return FileResponse(path, filename=row.filename, media_type=row.content_type or "application/octet-stream")


@router.get("/{ticket_id}")
def get_ticket(ticket_id: int, request: Request, db: Session = Depends(get_db)):
    get_current_user(request)
    ticket = _ticket_or_404(db, ticket_id)
    people = _people_for(db, [ticket])
    fixtures = _fixture_names(db, [ticket])
    comments = (
        db.query(models.TicketComment)
        .filter(models.TicketComment.ticket_id == ticket_id)
        .order_by(models.TicketComment.created_at)
        .all()
    )
    events = (
        db.query(models.TicketEvent)
        .filter(models.TicketEvent.ticket_id == ticket_id)
        .order_by(models.TicketEvent.created_at, models.TicketEvent.event_id)
        .all()
    )
    comment_people = _employee_map(
        db,
        {row.employee_id for row in comments} | {row.employee_id for row in events if row.employee_id},
    )
    points = (
        db.query(models.TicketPointEvent)
        .filter(models.TicketPointEvent.ticket_id == ticket_id)
        .order_by(models.TicketPointEvent.created_at)
        .all()
    )
    payload = _serialize(ticket, people, fixtures.get(ticket.fixture_id))
    payload["comments"] = [
        {
            "comment_id": row.comment_id,
            "employee_id": row.employee_id,
            "employee_name": _name(comment_people, row.employee_id),
            "body": row.body,
            "comment_kind": row.comment_kind or "comment",
            "created_at": row.created_at,
        }
        for row in comments
    ]
    activity = [
        {
            "id": f"e-{row.event_id}",
            "kind": row.kind,
            "employee_name": _name(comment_people, row.employee_id),
            "body": row.message,
            "created_at": row.created_at,
        }
        for row in events
    ]
    for row in comments:
        activity.append(
            {
                "id": f"c-{row.comment_id}",
                "kind": row.comment_kind or "comment",
                "employee_name": _name(comment_people, row.employee_id),
                "body": row.body,
                "created_at": row.created_at,
            }
        )
    if ticket.resolution_note and not any((row.comment_kind or "") == "resolution" for row in comments):
        activity.append(
            {
                "id": "legacy-resolution",
                "kind": "resolution",
                "employee_name": payload.get("resolved_by_name"),
                "body": ticket.resolution_note,
                "created_at": ticket.resolved_at or ticket.updated_at,
            }
        )
    activity.sort(key=lambda row: (str(row.get("created_at") or ""), row["id"]))
    payload["activity"] = activity
    payload["points"] = [
        {"points": row.points, "reason": row.reason, "employee_id": row.employee_id, "created_at": row.created_at}
        for row in points
    ]
    files = (
        db.query(models.TicketFile)
        .filter(models.TicketFile.ticket_id == ticket_id)
        .order_by(models.TicketFile.created_at)
        .all()
    )
    payload["files"] = [
        {
            "file_id": row.file_id,
            "filename": row.filename,
            "content_type": row.content_type,
            "file_size": row.file_size,
            "created_at": row.created_at,
        }
        for row in files
    ]
    return payload


ALLOWED_PROOF_EXT = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".pdf", ".txt", ".csv", ".log", ".xlsx", ".docx"}
MAX_PROOF_BYTES = 15 * 1024 * 1024


def _ticket_upload_dir() -> Path:
    path = Path(__file__).resolve().parents[2] / "uploads" / "tickets"
    path.mkdir(parents=True, exist_ok=True)
    return path


@router.post("/{ticket_id}/files")
async def upload_ticket_files(
    ticket_id: int,
    request: Request,
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    user = get_current_user(request)
    employee_id = employee_id_from_token(user)
    ticket = _ticket_or_404(db, ticket_id)
    saved = 0
    for upload in files:
        if not upload or not upload.filename:
            continue
        ext = Path(upload.filename).suffix.lower()
        if ext not in ALLOWED_PROOF_EXT:
            raise HTTPException(status_code=400, detail=f"{upload.filename} is not an allowed proof file")
        content = await upload.read()
        if len(content) > MAX_PROOF_BYTES:
            raise HTTPException(status_code=400, detail=f"{upload.filename} is larger than 15 MB")
        safe = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(upload.filename).name)[:120] or f"proof{ext}"
        stored = f"{uuid.uuid4().hex[:12]}_{safe}"
        (_ticket_upload_dir() / stored).write_bytes(content)
        db.add(
            models.TicketFile(
                ticket_id=ticket_id,
                employee_id=employee_id,
                filename=Path(upload.filename).name[:255],
                stored_name=stored,
                content_type=upload.content_type,
                file_size=len(content),
            )
        )
        saved += 1
    if not saved:
        raise HTTPException(status_code=400, detail="Choose a proof file to attach")
    _add_event(db, ticket_id, employee_id, "proof", f"Attached {saved} proof file(s)")
    ticket.updated_at = _now()
    db.commit()
    return get_ticket(ticket_id, request, db)


@router.post("/{ticket_id}/comments")
def add_comment(ticket_id: int, request: Request, data: dict, db: Session = Depends(get_db)):
    user = get_current_user(request)
    employee_id = employee_id_from_token(user)
    ticket = _ticket_or_404(db, ticket_id)
    body = str(data.get("body") or "").strip()
    if len(body) < 1:
        raise HTTPException(status_code=400, detail="Comment cannot be empty")
    _add_comment(db, ticket_id, employee_id, body, "comment")
    ticket.updated_at = _now()
    _notify_people(db, ticket, employee_id, "ticket_comment", f"Comment on T-{ticket_id}", body[:180])
    db.commit()
    return get_ticket(ticket_id, request, db)


@router.patch("/{ticket_id}")
def update_ticket(ticket_id: int, request: Request, data: dict, db: Session = Depends(get_db)):
    user = get_current_user(request)
    employee_id = employee_id_from_token(user)
    role = user.get("role")
    ticket = _ticket_or_404(db, ticket_id)
    if ticket.pm_id:
        raise HTTPException(
            status_code=400,
            detail="This ticket was created from a completed PM. Void that PM record to reverse it.",
        )
    admin = is_admin(role)
    editor = can_edit(role)
    assignee = ticket.assigned_to_employee_id == employee_id
    opener = ticket.opened_by_employee_id == employee_id

    if "assigned_to_employee_id" in data:
        if not editor:
            raise HTTPException(status_code=403, detail="View-only accounts cannot assign tickets")
        if not admin and not opener and not assignee:
            raise HTTPException(status_code=403, detail="Only an admin, the opener, or the current assignee can reassign")
        raw = data.get("assigned_to_employee_id")
        assigned_to = None if raw in ("", None) else int(raw)
        if assigned_to:
            person = db.query(models.Employee).filter(models.Employee.employee_id == assigned_to).first()
            if not person or person.employee_active is False:
                raise HTTPException(status_code=400, detail="Assignee not found")
        if assigned_to != ticket.assigned_to_employee_id:
            previous = ticket.assigned_to_employee_id
            handoff = str(data.get("handoff_note") or "").strip()
            if previous and len(handoff) < 3:
                raise HTTPException(
                    status_code=400,
                    detail="Add a handoff note so the next person knows what to do",
                )
            ticket.assigned_to_employee_id = assigned_to
            from_name = _person_name(db, previous)
            to_name = _person_name(db, assigned_to)
            _add_event(
                db,
                ticket.ticket_id,
                employee_id,
                "assigned",
                f"Handed off from {from_name} to {to_name}",
                from_id=previous,
                to_id=assigned_to,
            )
            if handoff:
                _add_comment(db, ticket.ticket_id, employee_id, handoff, "handoff")
            if assigned_to and assigned_to != employee_id:
                notify(
                    db,
                    assigned_to,
                    "ticket_assigned",
                    f"Ticket T-{ticket.ticket_id} handed to you",
                    handoff or ticket.title,
                    _link(ticket.ticket_id),
                )
            if previous and previous != employee_id and previous != assigned_to:
                notify(
                    db,
                    previous,
                    "ticket_updated",
                    f"T-{ticket.ticket_id} was handed to {to_name}",
                    handoff or ticket.title,
                    _link(ticket.ticket_id),
                )

    details_changed = False
    if "title" in data:
        if not admin and not opener:
            raise HTTPException(status_code=403, detail="Only an admin or the opener can edit this ticket")
        title = str(data.get("title") or "").strip()
        if len(title) < 3:
            raise HTTPException(status_code=400, detail="Title must be at least 3 characters")
        if title[:200] != ticket.title:
            ticket.title = title[:200]
            details_changed = True

    if "description" in data:
        if not admin and not opener:
            raise HTTPException(status_code=403, detail="Only an admin or the opener can edit this ticket")
        description = str(data.get("description") or "").strip() or None
        if description != ticket.description:
            ticket.description = description
            details_changed = True

    if "priority" in data and data.get("priority"):
        if not admin and not opener:
            raise HTTPException(status_code=403, detail="Only an admin or the opener can change priority")
        priority = str(data["priority"]).strip().lower()
        if priority not in PRIORITIES:
            raise HTTPException(status_code=400, detail="Unknown priority")
        if priority != ticket.priority:
            ticket.priority = priority
            details_changed = True

    if "due_at" in data:
        if not admin and not opener:
            raise HTTPException(status_code=403, detail="Only an admin or the opener can change the due date")
        due_at = _parse_due(data.get("due_at"))
        if due_at != ticket.due_at:
            ticket.due_at = due_at
            details_changed = True

    if details_changed:
        _add_event(db, ticket.ticket_id, employee_id, "updated", "Updated ticket details")

    if "status" in data and data.get("status"):
        status = str(data["status"]).strip().lower()
        if status not in STATUSES:
            raise HTTPException(status_code=400, detail="Unknown status")
        previous = ticket.status
        if status != previous:
            if status == "in_progress" and not (admin or assignee or opener):
                raise HTTPException(status_code=403, detail="Only the assignee, opener, or an admin can start this ticket")
            if status == "in_progress":
                _add_event(db, ticket.ticket_id, employee_id, "started", "Started work")
            if status == "resolved":
                if not (admin or assignee):
                    raise HTTPException(status_code=403, detail="Only the assignee or an admin can resolve this ticket")
                note = str(data.get("resolution_note") or data.get("comment") or "").strip()
                if len(note) < 3:
                    raise HTTPException(status_code=400, detail="Write how it was resolved in the comment")
                ticket.resolution_note = note
                ticket.resolved_at = _now()
                ticket.resolved_by_employee_id = employee_id
                if not ticket.assigned_to_employee_id:
                    ticket.assigned_to_employee_id = employee_id
                _add_comment(db, ticket.ticket_id, employee_id, note, "resolution")
                _add_event(db, ticket.ticket_id, employee_id, "resolved", "Marked resolved")
                _award_resolve(db, ticket, ticket.assigned_to_employee_id or employee_id)
            if status == "closed":
                if previous != "resolved":
                    raise HTTPException(status_code=400, detail="Resolve the ticket before closing it")
                if not (admin or opener):
                    raise HTTPException(status_code=403, detail="Only the opener or an admin can close a resolved ticket")
                ticket.closed_at = _now()
                _add_event(db, ticket.ticket_id, employee_id, "closed", "Closed the ticket")
            if status == "cancelled":
                if not (admin or opener):
                    raise HTTPException(status_code=403, detail="Only the opener or an admin can cancel a ticket")
                if previous in ("resolved", "closed"):
                    raise HTTPException(status_code=400, detail="A resolved ticket cannot be cancelled")
                reason = str(data.get("cancel_note") or data.get("comment") or "").strip()
                if len(reason) < 3:
                    raise HTTPException(status_code=400, detail="Write why this ticket is being cancelled")
                _add_comment(db, ticket.ticket_id, employee_id, reason, "cancel")
                _add_event(db, ticket.ticket_id, employee_id, "cancelled", "Cancelled the ticket")
            if status == "open" and previous == "cancelled":
                if not (admin or opener):
                    raise HTTPException(status_code=403, detail="Only the opener or an admin can reopen a cancelled ticket")
                reason = str(data.get("reopen_note") or data.get("comment") or "").strip()
                if len(reason) < 3:
                    raise HTTPException(status_code=400, detail="Write why this ticket is being reopened")
                _add_comment(db, ticket.ticket_id, employee_id, reason, "reopen")
                _add_event(db, ticket.ticket_id, employee_id, "reopened", "Reopened the cancelled ticket")
            if status in ("open", "in_progress") and previous in ("resolved", "closed"):
                if not (admin or opener):
                    raise HTTPException(status_code=403, detail="Only the opener or an admin can reopen a ticket")
                reason = str(data.get("reopen_note") or data.get("comment") or "").strip()
                if len(reason) < 3:
                    raise HTTPException(status_code=400, detail="Write why this ticket is being reopened")
                _penalize_reopen(db, ticket)
                _add_comment(db, ticket.ticket_id, employee_id, reason, "reopen")
                _add_event(db, ticket.ticket_id, employee_id, "reopened", "Reopened the ticket")
                ticket.resolution_note = None
                ticket.resolved_at = None
                ticket.resolved_by_employee_id = None
                ticket.closed_at = None
            ticket.status = status
            _notify_people(
                db,
                ticket,
                employee_id,
                "ticket_updated",
                f"T-{ticket.ticket_id} is now {status.replace('_', ' ')}",
                ticket.title,
            )

    ticket.updated_at = _now()
    log_action(db, user, "ticket_update", "ticket", ticket.ticket_id, f"Updated ticket T-{ticket.ticket_id}")
    db.commit()
    return get_ticket(ticket_id, request, db)
