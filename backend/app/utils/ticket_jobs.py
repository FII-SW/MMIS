"""Daily reminder for tickets that are past their due date."""
import logging
from datetime import datetime, timezone

from .. import models
from .notifications import notify
from .roles import is_admin

logger = logging.getLogger(__name__)

OPEN_STATUSES = ("open", "in_progress")
MAX_LISTED = 8


def _aware(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _trim(lines: list[str]) -> str:
    if len(lines) <= MAX_LISTED:
        return "; ".join(lines)
    shown = "; ".join(lines[:MAX_LISTED])
    return f"{shown}; and {len(lines) - MAX_LISTED} more"


def send_overdue_ticket_alerts(db) -> int:
    """Notify the assignee, or the opener when nobody is assigned, and the admins."""
    now = datetime.now(timezone.utc)
    tickets = (
        db.query(models.Ticket)
        .filter(
            models.Ticket.status.in_(OPEN_STATUSES),
            models.Ticket.due_at.isnot(None),
            models.Ticket.due_at < now,
        )
        .order_by(models.Ticket.due_at)
        .all()
    )
    if not tickets:
        logger.info("[TICKET JOBS] No overdue tickets.")
        return 0

    employees = {
        row.employee_id: row
        for row in db.query(models.Employee).filter(models.Employee.employee_active.isnot(False)).all()
    }

    def line(ticket):
        due = _aware(ticket.due_at).date().isoformat()
        return f"T-{ticket.ticket_id} {ticket.title} (due {due})"

    by_person: dict[int, list] = {}
    for ticket in tickets:
        owner = ticket.assigned_to_employee_id or ticket.opened_by_employee_id
        if owner:
            by_person.setdefault(owner, []).append(ticket)

    for employee_id, owned in by_person.items():
        if employee_id not in employees:
            continue
        lines = [line(ticket) for ticket in owned]
        title = "1 ticket is overdue" if len(owned) == 1 else f"{len(owned)} tickets are overdue"
        link = (
            f"/dashboard/tickets?ticket={owned[0].ticket_id}"
            if len(owned) == 1
            else "/dashboard/tickets"
        )
        notify(db, employee_id, "ticket_overdue", title, _trim(lines), link)

    admin_lines = [line(ticket) for ticket in tickets]
    admin_title = "1 ticket is overdue" if len(tickets) == 1 else f"{len(tickets)} tickets are overdue"
    for employee in employees.values():
        if not is_admin(employee.employee_access_level):
            continue
        if employee.employee_id in by_person:
            continue
        notify(
            db,
            employee.employee_id,
            "ticket_overdue",
            admin_title,
            f"{_trim(admin_lines)}. Follow up with the people responsible.",
            "/dashboard/tickets",
        )

    db.commit()
    logger.info("[TICKET JOBS] Reminded people about %s overdue tickets.", len(tickets))
    return len(tickets)
