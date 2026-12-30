"""Turn a completed PM into a closed PM ticket so the technician's KPI can count it.

A normal open ticket for every PM would fill the board. These tickets are created
already closed, stay off the default board, and award 5 points for any PM type.
"""
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from .. import models

PM_POINTS = 5
PM_TYPE_LABELS = {"weekly": "Weekly", "biweekly": "Biweekly", "monthly": "Monthly", "custom": "Customized"}


def _now():
    return datetime.now(timezone.utc)


def pm_points_for(pm_type: str) -> int:
    return PM_POINTS


def create_pm_completion_ticket(db: Session, record: models.FixturePMRecord, fixture: models.Fixture | None = None):
    """Create one closed PM ticket and award points. Safe to call twice for the same PM."""
    if not record or not record.pm_id or not record.performed_by_employee_id or record.voided:
        return None
    existing = db.query(models.Ticket).filter(models.Ticket.pm_id == record.pm_id).first()
    if existing:
        return existing

    fixture = fixture or db.query(models.Fixture).filter(models.Fixture.fixture_id == record.fixture_id).first()
    fixture_name = fixture.fixture_name if fixture else f"Fixture {record.fixture_id}"
    label = PM_TYPE_LABELS.get(record.pm_type, record.pm_type)
    result = (record.overall_result or "passed").lower()
    points = pm_points_for(record.pm_type)
    when = record.performed_at or _now()
    title = f"{label} PM completed on {fixture_name}"[:200]
    note = f"{label} PM #{record.pm_id} on {fixture_name} was recorded as {result}."

    ticket = models.Ticket(
        title=title,
        description=note,
        ticket_type="pm",
        priority="low",
        status="closed",
        project_name=record.project_name or (fixture.project_name if fixture else None),
        test_area=record.test_area or (fixture.test_area if fixture else None),
        fixture_id=record.fixture_id,
        pm_id=record.pm_id,
        opened_by_employee_id=record.performed_by_employee_id,
        assigned_to_employee_id=record.performed_by_employee_id,
        resolution_note=note,
        resolved_at=when,
        resolved_by_employee_id=record.performed_by_employee_id,
        closed_at=when,
        created_at=when,
        updated_at=when,
    )
    db.add(ticket)
    db.flush()
    db.add(
        models.TicketEvent(
            ticket_id=ticket.ticket_id,
            employee_id=record.performed_by_employee_id,
            kind="closed",
            message=f"Closed from completed {label} PM",
        )
    )
    db.add(
        models.TicketPointEvent(
            ticket_id=ticket.ticket_id,
            employee_id=record.performed_by_employee_id,
            points=points,
            reason=f"Completed {label} PM on {fixture_name}",
            created_at=when,
        )
    )
    return ticket


def reverse_pm_completion_ticket(db: Session, pm_id: int, reason: str):
    """Take PM points back and cancel the linked ticket when a PM is voided or deleted."""
    ticket = db.query(models.Ticket).filter(models.Ticket.pm_id == pm_id).first()
    if not ticket:
        return None
    last = (
        db.query(models.TicketPointEvent)
        .filter(models.TicketPointEvent.ticket_id == ticket.ticket_id)
        .order_by(models.TicketPointEvent.event_id.desc())
        .first()
    )
    if last and last.points > 0:
        db.add(
            models.TicketPointEvent(
                ticket_id=ticket.ticket_id,
                employee_id=last.employee_id,
                points=-last.points,
                reason=reason[:200],
            )
        )
    ticket.status = "cancelled"
    ticket.updated_at = _now()
    db.add(
        models.TicketEvent(
            ticket_id=ticket.ticket_id,
            employee_id=None,
            kind="cancelled",
            message=reason[:500],
        )
    )
    return ticket


def align_pm_completion_points(db: Session) -> int:
    """Bring already awarded PM tickets up to 5 points. Voided PMs stay at zero."""
    changed = 0
    tickets = (
        db.query(models.Ticket)
        .filter(models.Ticket.pm_id.isnot(None), models.Ticket.status != "cancelled")
        .all()
    )
    for ticket in tickets:
        total = sum(
            row.points
            for row in db.query(models.TicketPointEvent).filter(models.TicketPointEvent.ticket_id == ticket.ticket_id)
        )
        if total == PM_POINTS or total <= 0:
            continue
        db.add(
            models.TicketPointEvent(
                ticket_id=ticket.ticket_id,
                employee_id=ticket.resolved_by_employee_id or ticket.assigned_to_employee_id,
                points=PM_POINTS - total,
                reason="PM completion set to 5 points",
            )
        )
        changed += 1
    return changed


def backfill_pm_completion_tickets(db: Session) -> int:
    """Create closed PM tickets for PM records that do not have one yet."""
    linked = {row[0] for row in db.query(models.Ticket.pm_id).filter(models.Ticket.pm_id.isnot(None)).all()}
    created = 0
    records = (
        db.query(models.FixturePMRecord)
        .filter(models.FixturePMRecord.voided.is_(False), models.FixturePMRecord.performed_by_employee_id.isnot(None))
        .all()
    )
    fixtures = {
        fixture.fixture_id: fixture
        for fixture in db.query(models.Fixture).filter(
            models.Fixture.fixture_id.in_({record.fixture_id for record in records} or {0})
        )
    }
    for record in records:
        if record.pm_id in linked:
            continue
        if create_pm_completion_ticket(db, record, fixtures.get(record.fixture_id)):
            created += 1
    aligned = align_pm_completion_points(db)
    if created or aligned:
        db.commit()
    return created
