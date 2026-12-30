# backend/app/routes/maintenance.py
import json
import math
import os
import re
import shutil
import uuid
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..utils.auth_deps import employee_id_from_token, get_current_user, require_editor
from ..utils.pm_checklists import (
    MAINTENANCE_TYPES,
    MAX_ACTIVATION_COUNTER,
    MAX_DOWNTIME_MINUTES,
    PM_COVERS,
    PM_DUE_SOON_DAYS,
    PM_DUPLICATE_WINDOW_HOURS,
    PM_INTERVAL_DAYS,
    PM_EXACT_TEST_AREAS,
    PM_TEST_AREA_PREFIXES,
    PM_TYPE_LABELS,
    RESULT_VALUES,
    checklist_item_ids,
    get_checklist,
    get_pm_types,
    normalize_checklist_body,
    recordable_pm_types,
    resolve_fixture_pm_types,
)
from ..utils.app_settings import get_setting
from ..utils.fixture_lifecycle import (
    LIFECYCLE_PRODUCTION,
    hold_label,
    lifecycle_label,
    pm_suppress_state,
)
from ..utils.pm_schedule import PLANT_TZ, pm_due_at
from ..utils.remarks import clean_remarks
from ..utils.notifications import notify
from ..utils.audit import log_action
from ..utils.roles import is_super_admin

router = APIRouter(prefix="/maintenance", tags=["Maintenance"])

BOARD_TEST_STATUSES = ("pass", "fail")
BOARD_SCREENSHOT_EXTENSIONS = {".jpg", ".jpeg", ".png", ".gif", ".webp"}
MAX_BOARD_SCREENSHOT_BYTES = 8 * 1024 * 1024


def _board_screenshots_dir() -> Path:
    backend_dir = Path(__file__).resolve().parents[2]
    return backend_dir / "uploads" / "board_test_screenshots"

# Lower rank = more urgent; a fixture's overall state is its most urgent PM type.
# "never" = no PM recorded yet and the first one is not due yet.
# paused / on_hold / development = not counted as overdue.
STATE_RANK = {
    "overdue": 0,
    "due_soon": 1,
    "never": 2,
    "ok": 3,
    "paused": 4,
    "on_hold": 5,
    "development": 6,
}
MAX_PARTS_PER_PM = 20


class ChecklistResult(BaseModel):
    item_id: str
    result: str


class PartUsage(BaseModel):
    item_id: int
    quantity: int


class PMRecordCreate(BaseModel):
    pm_type: str
    results: list[ChecklistResult]
    notes: str | None = None
    parts_replaced: str | None = None
    parts: list[PartUsage] = []
    indysoft_recorded: bool = False
    confirm_duplicate: bool = False
    maintenance_type: str | None = None
    activation_counter: int | None = None
    commodity_replacement: str | None = Field(default=None, max_length=2000)
    downtime_minutes: int | None = None
    # Board validation before release to production
    board_serial_number: str | None = Field(default=None, max_length=100)
    board_gpn: str | None = Field(default=None, max_length=100)
    board_test_status: str | None = Field(default=None, max_length=20)
    board_test_screenshot_url: str | None = Field(default=None, max_length=500)


DETAIL_FIELDS = {
    "maintenance_type": "Maintenance type (Preventive / Corrective)",
    "activation_counter": "Activation counter",
    "commodity_replacement": "Commodity replaced (condition and location)",
    "downtime_minutes": "Downtime while performing maintenance",
}


def clean_detail(field: str, value):
    """Validate one maintenance detail and return how it is stored (None when empty)."""
    if field == "maintenance_type":
        value = (value or "").strip().lower() or None
        if value is not None and value not in MAINTENANCE_TYPES:
            raise HTTPException(status_code=400, detail="Maintenance type must be Preventive or Corrective")
        return value
    if field in ("activation_counter", "downtime_minutes"):
        if value is None:
            return None
        limit = MAX_ACTIVATION_COUNTER if field == "activation_counter" else MAX_DOWNTIME_MINUTES
        if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= limit:
            raise HTTPException(
                status_code=400, detail=f"{DETAIL_FIELDS[field]} must be a whole number from 0 to {limit:,}"
            )
        return value
    return str(value or "").strip() or None


def _get_fixture_or_404(db: Session, fixture_id: int) -> models.Fixture:
    fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == fixture_id).first()
    if not fixture:
        raise HTTPException(status_code=404, detail="Fixture not found")
    return fixture


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _empty_counts() -> dict:
    return {state: 0 for state in STATE_RANK}


def assignee_names(db: Session, fixtures) -> dict[int, str]:
    """employee_id -> name for the assignees of these fixtures' PMs and the Super Admins who assigned them."""
    ids = {
        employee_id
        for f in fixtures
        for employee_id in (
            getattr(f, "pm_assigned_employee_id", None),
            getattr(f, "pm_assigned_by_employee_id", None),
        )
        if employee_id
    }
    if not ids:
        return {}
    return dict(
        db.query(models.Employee.employee_id, models.Employee.employee_name)
        .filter(models.Employee.employee_id.in_(ids))
        .all()
    )


def _serialize_fixture(fixture: models.Fixture, assignees: dict[int, str] | None = None) -> dict:
    assigned_id = getattr(fixture, "pm_assigned_employee_id", None)
    assigned_by_id = getattr(fixture, "pm_assigned_by_employee_id", None) if assigned_id else None
    return {
        "fixture_id": fixture.fixture_id,
        "fixture_name": fixture.fixture_name,
        "project_name": fixture.project_name,
        "test_area": fixture.test_area,
        "category": getattr(fixture, "category", None),
        "asset_tag": fixture.asset_tag,
        "fixture_serial_number": fixture.fixture_serial_number,
        "manufacturer": fixture.manufacturer,
        "production_line": fixture.production_line,
        "lifecycle_status": getattr(fixture, "lifecycle_status", None) or LIFECYCLE_PRODUCTION,
        "lifecycle_label": lifecycle_label(getattr(fixture, "lifecycle_status", None)),
        "hold_reason": getattr(fixture, "hold_reason", None),
        "hold_label": hold_label(getattr(fixture, "hold_reason", None)),
        "pm_paused": bool(getattr(fixture, "pm_paused", False)),
        "pm_pause_reason": getattr(fixture, "pm_pause_reason", None),
        "pm_paused_at": getattr(fixture, "pm_paused_at", None),
        "pm_assigned_employee_id": assigned_id,
        "pm_assigned_to": (assignees or {}).get(assigned_id) if assigned_id else None,
        "pm_assigned_at": getattr(fixture, "pm_assigned_at", None) if assigned_id else None,
        "pm_assigned_by": (assignees or {}).get(assigned_by_id) if assigned_by_id else None,
        "pm_cadence_override": getattr(fixture, "pm_cadence_override", None) or None,
        "pm_types": resolve_fixture_pm_types(fixture),
        "pm_types_default": get_pm_types(fixture.test_area, fixture.project_name),
        "recordable_pm_types": recordable_pm_types(fixture),
    }


def _active_records():
    """Filter for PM records that count (not voided)."""
    return models.FixturePMRecord.voided.is_(False)


def _serialize_record(record: models.FixturePMRecord, employee_name: str | None) -> dict:
    try:
        checklist = json.loads(record.checklist_results or "[]")
    except ValueError:
        checklist = []
    return {
        "pm_id": record.pm_id,
        "fixture_id": record.fixture_id,
        "pm_type": record.pm_type,
        "overall_result": record.overall_result,
        "checklist": checklist,
        "notes": record.notes,
        "parts_replaced": record.parts_replaced,
        "indysoft_recorded": bool(record.indysoft_recorded),
        "maintenance_type": record.maintenance_type,
        "activation_counter": record.activation_counter,
        "commodity_replacement": record.commodity_replacement,
        "downtime_minutes": record.downtime_minutes,
        "board_serial_number": getattr(record, "board_serial_number", None),
        "board_gpn": getattr(record, "board_gpn", None),
        "board_test_status": getattr(record, "board_test_status", None),
        "board_test_screenshot_url": getattr(record, "board_test_screenshot_url", None),
        "project_name": record.project_name,
        "test_area": record.test_area,
        "performed_by_employee_id": record.performed_by_employee_id,
        "performed_by": employee_name,
        "performed_at": record.performed_at,
        "voided": bool(record.voided),
        "voided_at": record.voided_at,
        "void_reason": record.void_reason,
        "edited_at": record.edited_at,
    }


def _parts_by_pm(db: Session, pm_ids: list[int]) -> dict[int, list[dict]]:
    """Inventory parts taken from stock while recording each PM."""
    if not pm_ids:
        return {}
    rows = (
        db.query(
            models.Transaction.pm_id,
            models.Transaction.transaction_id,
            models.Transaction.quantity_used,
            models.Inventory.item_id,
            models.Inventory.item_name,
            models.Inventory.item_part_number,
        )
        .outerjoin(models.Inventory, models.Transaction.item_id == models.Inventory.item_id)
        .filter(models.Transaction.pm_id.in_(pm_ids))
        .all()
    )
    parts: dict[int, list[dict]] = {}
    for row in rows:
        parts.setdefault(row.pm_id, []).append(
            {
                "transaction_id": row.transaction_id,
                "item_id": row.item_id,
                "item_name": row.item_name,
                "item_part_number": row.item_part_number,
                "quantity": row.quantity_used,
            }
        )
    return parts


def _latest_pm_records(db: Session, fixture_ids: list[int]) -> dict:
    """Map (fixture_id, pm_type) -> (latest record, technician name)."""
    if not fixture_ids:
        return {}

    record_model = models.FixturePMRecord
    latest = (
        db.query(
            record_model.fixture_id,
            record_model.pm_type,
            func.max(record_model.performed_at).label("last_at"),
        )
        .filter(record_model.fixture_id.in_(fixture_ids), _active_records())
        .group_by(record_model.fixture_id, record_model.pm_type)
        .subquery()
    )
    rows = (
        db.query(record_model, models.Employee.employee_name)
        .join(
            latest,
            and_(
                record_model.fixture_id == latest.c.fixture_id,
                record_model.pm_type == latest.c.pm_type,
                record_model.performed_at == latest.c.last_at,
            ),
        )
        .outerjoin(
            models.Employee,
            record_model.performed_by_employee_id == models.Employee.employee_id,
        )
        .filter(_active_records())
        .all()
    )
    return {(record.fixture_id, record.pm_type): (record, name) for record, name in rows}


PM_FRESH_START = "2027-01-01"


def _plant_start(raw: str) -> datetime | None:
    """A YYYY-MM-DD tracking date starts at midnight in plant time."""
    try:
        if len(raw) == 10:
            day = date.fromisoformat(raw)
            return datetime(day.year, day.month, day.day, tzinfo=PLANT_TZ).astimezone(timezone.utc)
        return _as_utc(datetime.fromisoformat(raw))
    except ValueError:
        return None


def _pm_tracking_start(db: Session) -> datetime | None:
    """When the current PM clock starts: the Super Admin setting, else MMIS_PM_START_DATE,
    else 1 January 2027.

    PM records before this date stay in history. They do not decide weekly, biweekly, or
    monthly status, so the new year starts clean.
    """
    raw = get_setting(db, "pm_start_date").strip() or os.getenv("MMIS_PM_START_DATE", "").strip() or PM_FRESH_START
    return _plant_start(raw) or _plant_start(PM_FRESH_START)


def pm_baseline(fixture, tracking_start: datetime | None) -> datetime | None:
    """When the PM clock starts for a fixture with no record: tracking start, or the resume date
    after a pause. The date the fixture was added to MMIS is ignored on purpose: fixtures entered
    late were already in service, so they follow the same work weeks as every other fixture."""
    if tracking_start is None:
        return None
    resumed = _as_utc(getattr(fixture, "pm_resumed_at", None))
    return max(tracking_start, resumed) if resumed else tracking_start


def pm_first_interval(fixture, tracking_start: datetime | None) -> bool:
    """True when the clock is the tracking start, so the first PM gets a full interval."""
    resumed = _as_utc(getattr(fixture, "pm_resumed_at", None))
    if resumed is None:
        return True
    return tracking_start is not None and resumed <= tracking_start


def _due_state(pm_type: str, next_due: datetime, now: datetime) -> tuple[str, int]:
    # Plant calendar days so end-of-day UTC timestamps do not add an extra day.
    days = (next_due.astimezone(PLANT_TZ).date() - now.astimezone(PLANT_TZ).date()).days
    if days < 0:
        state = "overdue"
    elif days <= PM_DUE_SOON_DAYS[pm_type]:
        state = "due_soon"
    else:
        state = "ok"
    return state, days


def _pm_entry(
    pm_type: str,
    latest: tuple | None,
    now: datetime,
    baseline: datetime | None = None,
    first_interval: bool = True,
) -> dict:
    """PM status for one type. `baseline` starts the clock when no PM has been recorded yet."""
    entry = {
        "label": PM_TYPE_LABELS[pm_type],
        "interval_days": PM_INTERVAL_DAYS[pm_type],
        "last_performed_at": None,
        "last_performed_by": None,
        "last_result": None,
        "covered_by": None,
        "next_due_at": None,
        "days_until_due": None,
        "state": "never",
    }
    record, name = latest if latest else (None, None)
    last = _as_utc(record.performed_at) if record is not None else None

    if last is None:
        if baseline is None:
            return entry
        next_due = pm_due_at(pm_type, None, baseline, first_interval=first_interval)
        state, days = _due_state(pm_type, next_due, now)
        entry.update(
            {
                "next_due_at": next_due,
                "days_until_due": days,
                "state": "never" if state == "ok" else state,
            }
        )
        return entry

    next_due = pm_due_at(pm_type, last, baseline, first_interval=first_interval)
    state, days = _due_state(pm_type, next_due, now)
    record_type = getattr(record, "pm_type", pm_type)
    failed = (getattr(record, "overall_result", None) or "").lower() == "failed"
    # A failed PM does not clear the clock. The fixture stays overdue until a later PM passes.
    if failed:
        state = "overdue"
    entry.update(
        {
            "last_performed_at": last,
            "last_performed_by": name,
            "last_result": record.overall_result,
            "covered_by": record_type if record_type != pm_type else None,
            "next_due_at": next_due,
            "days_until_due": days,
            "state": state,
            "failed_open": failed,
        }
    )
    return entry


def _latest_covering(fixture_id: int, pm_type: str, latest_map: dict) -> tuple | None:
    """Most recent record of this PM type, or of a larger PM type that includes it."""
    candidates = [latest_map.get((fixture_id, pm_type))]
    candidates += [
        latest_map.get((fixture_id, other))
        for other, covered in PM_COVERS.items()
        if pm_type in covered
    ]
    candidates = [c for c in candidates if c and _as_utc(c[0].performed_at)]
    return max(candidates, key=lambda c: _as_utc(c[0].performed_at), default=None)


def _fixture_pm(
    fixture: models.Fixture,
    latest_map: dict,
    now: datetime,
    tracking_start: datetime | None = None,
) -> dict:
    pm_types = resolve_fixture_pm_types(fixture)
    baseline = pm_baseline(fixture, tracking_start)
    first_interval = pm_first_interval(fixture, tracking_start)
    status = {}
    for pm_type in pm_types:
        latest = _latest_covering(fixture.fixture_id, pm_type, latest_map)
        if tracking_start and latest and _as_utc(latest[0].performed_at) < tracking_start:
            latest = None
        status[pm_type] = _pm_entry(pm_type, latest, now, baseline, first_interval)
    suppress = pm_suppress_state(fixture) if pm_types else None
    recordable = recordable_pm_types(fixture)
    if suppress:
        for entry in status.values():
            entry["state"] = suppress
        return {
            "pm_types": pm_types,
            "recordable_pm_types": recordable,
            "status": status,
            "state": suppress,
            "days_until_due": None,
        }
    worst = min(status.values(), key=lambda e: STATE_RANK[e["state"]], default=None)
    due_days = [e["days_until_due"] for e in status.values() if e["days_until_due"] is not None]
    return {
        "pm_types": pm_types,
        "recordable_pm_types": recordable,
        "status": status,
        "state": worst["state"] if worst else None,
        "days_until_due": min(due_days) if due_days else None,
    }


@router.get("/checklists/{pm_type}")
def get_pm_checklist(
    pm_type: str,
    test_area: str | None = None,
    project: str | None = None,
    fixture_id: int | None = None,
    db: Session = Depends(get_db),
):
    allow_borrow = False
    if fixture_id is not None:
        fixture = _get_fixture_or_404(db, fixture_id)
        test_area = fixture.test_area
        project = fixture.project_name
        allow_borrow = bool(getattr(fixture, "pm_cadence_override", None))
    try:
        checklist = get_checklist(
            pm_type, test_area, db, project_name=project, allow_borrow=allow_borrow
        )
    except Exception:
        # Template overlay failed — still serve the built-in checklist.
        checklist = get_checklist(
            pm_type, test_area, db=None, project_name=project, allow_borrow=allow_borrow
        )
    if not checklist:
        raise HTTPException(
            status_code=404,
            detail=f"No {pm_type} PM checklist is configured for test area '{test_area or ''}'",
        )
    return checklist


class ProjectChecklistSave(BaseModel):
    project_name: str | None = None
    test_area: str | None = None
    fixture_id: int | None = None
    title: str | None = None
    description: str | None = None
    summary: str | None = None
    reference: str | None = None
    note: str | None = None
    sections: list[dict]


def _checklist_scope(
    db: Session,
    pm_type: str,
    project: str | None,
    test_area: str | None,
    fixture_id: int | None,
) -> tuple[str, str, str, bool]:
    allow_borrow = False
    if fixture_id is not None:
        fixture = _get_fixture_or_404(db, fixture_id)
        project = fixture.project_name
        test_area = fixture.test_area
        allow_borrow = bool(getattr(fixture, "pm_cadence_override", None))
    project = (project or "").strip()
    test_area = (test_area or "").strip()
    pm_type = (pm_type or "").strip().lower()
    if not project or not test_area:
        raise HTTPException(status_code=400, detail="Project and test area are required")
    if pm_type not in PM_TYPE_LABELS:
        raise HTTPException(status_code=404, detail="That PM type is not configured")
    return project, test_area, pm_type, allow_borrow


def _project_checklist_row(db: Session, project: str, test_area: str, pm_type: str):
    return (
        db.query(models.PMProjectChecklist)
        .filter(
            models.PMProjectChecklist.project_name == project,
            models.PMProjectChecklist.test_area == test_area,
            models.PMProjectChecklist.pm_type == pm_type,
        )
        .first()
    )


def _blocked_project_removals(
    db: Session, project: str, test_area: str, pm_type: str, removed: set[str]
) -> list[str]:
    if not removed:
        return []
    rows = (
        db.query(models.PMIssue.task)
        .join(models.Fixture, models.Fixture.fixture_id == models.PMIssue.fixture_id)
        .filter(
            models.Fixture.project_name == project,
            models.Fixture.test_area == test_area,
            models.PMIssue.pm_type == pm_type,
            models.PMIssue.status == "open",
            models.PMIssue.item_id.in_(removed),
        )
        .distinct()
        .all()
    )
    return [row[0] for row in rows]


def _load_project_checklist(
    db: Session, pm_type: str, project: str, test_area: str, allow_borrow: bool
) -> dict:
    checklist = get_checklist(
        pm_type, test_area, db, project_name=project, allow_borrow=allow_borrow
    )
    if not checklist:
        raise HTTPException(
            status_code=404,
            detail=f"No {pm_type} PM checklist is configured for test area '{test_area}'",
        )
    return checklist


@router.get("/project-checklists/{pm_type}")
def get_project_checklist(
    pm_type: str,
    request: Request,
    project: str | None = None,
    test_area: str | None = None,
    fixture_id: int | None = None,
    db: Session = Depends(get_db),
):
    get_current_user(request)
    project, test_area, pm_type, allow_borrow = _checklist_scope(
        db, pm_type, project, test_area, fixture_id
    )
    return _load_project_checklist(db, pm_type, project, test_area, allow_borrow)


@router.put("/project-checklists/{pm_type}")
def save_project_checklist(
    pm_type: str,
    payload: ProjectChecklistSave,
    request: Request,
    db: Session = Depends(get_db),
):
    actor = require_editor(request)
    project, test_area, pm_type, allow_borrow = _checklist_scope(
        db, pm_type, payload.project_name, payload.test_area, payload.fixture_id
    )
    current = _load_project_checklist(db, pm_type, project, test_area, allow_borrow)
    try:
        body = normalize_checklist_body(
            payload.model_dump() if hasattr(payload, "model_dump") else payload.dict()
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    removed = checklist_item_ids({"sections": current.get("sections") or []}) - checklist_item_ids(body)
    blocked = _blocked_project_removals(db, project, test_area, pm_type, removed)
    if blocked:
        shown = "; ".join(blocked[:5])
        raise HTTPException(
            status_code=400,
            detail=(
                "These tasks still have open issues, so they can't be removed yet: "
                f"{shown}. Resolve the issues first, or leave the task on the checklist."
            ),
        )

    row = _project_checklist_row(db, project, test_area, pm_type)
    if row is None:
        row = models.PMProjectChecklist(
            project_name=project, test_area=test_area, pm_type=pm_type, body="{}"
        )
        db.add(row)
    row.body = json.dumps(body)
    row.updated_at = datetime.now(timezone.utc)
    row.updated_by_employee_id = employee_id_from_token(actor)
    label = PM_TYPE_LABELS[pm_type]
    log_action(
        db,
        actor,
        "update",
        "pm_project_checklist",
        f"{project}:{test_area}:{pm_type}",
        f"Saved the {project} {test_area} {label} checklist ({len(checklist_item_ids(body))} tasks)",
    )
    db.commit()
    return _load_project_checklist(db, pm_type, project, test_area, allow_borrow)


@router.delete("/project-checklists/{pm_type}")
def reset_project_checklist(
    pm_type: str,
    request: Request,
    project: str | None = None,
    test_area: str | None = None,
    fixture_id: int | None = None,
    db: Session = Depends(get_db),
):
    actor = require_editor(request)
    project, test_area, pm_type, allow_borrow = _checklist_scope(
        db, pm_type, project, test_area, fixture_id
    )
    current = _load_project_checklist(db, pm_type, project, test_area, allow_borrow)
    row = _project_checklist_row(db, project, test_area, pm_type)
    if row is None:
        return current
    db.delete(row)
    db.flush()
    restored = _load_project_checklist(db, pm_type, project, test_area, allow_borrow)
    removed = checklist_item_ids({"sections": current.get("sections") or []}) - checklist_item_ids(
        {"sections": restored.get("sections") or []}
    )
    blocked = _blocked_project_removals(db, project, test_area, pm_type, removed)
    if blocked:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Reset would remove tasks that still have open issues. Resolve those issues first.",
        )
    label = PM_TYPE_LABELS[pm_type]
    log_action(
        db,
        actor,
        "update",
        "pm_project_checklist",
        f"{project}:{test_area}:{pm_type}",
        f"Restored the shared {label} checklist for {project} {test_area}",
    )
    db.commit()
    return restored


def _pm_test_area_filter():
    clauses = [
        func.upper(models.Fixture.test_area).like(f"{prefix}%")
        for prefix in PM_TEST_AREA_PREFIXES
    ]
    for area in PM_EXACT_TEST_AREAS:
        clauses.append(func.upper(models.Fixture.test_area) == area.upper())
    return or_(*clauses)


@router.get("/overview")
def get_pm_overview(
    project: str | None = None,
    test_area: str | None = None,
    pm_only: bool = False,
    db: Session = Depends(get_db),
):
    """Fixtures for a location (or all PM fixtures) with PM status per fixture and summary counts."""
    query = db.query(models.Fixture)
    if project:
        query = query.filter(models.Fixture.project_name == project)
    if test_area:
        query = query.filter(models.Fixture.test_area == test_area)
    if pm_only:
        query = query.filter(_pm_test_area_filter())
    fixtures = query.order_by(models.Fixture.fixture_name).all()

    now = datetime.now(timezone.utc)
    tracking_start = _pm_tracking_start(db)
    latest_map = _latest_pm_records(
        db, [f.fixture_id for f in fixtures if resolve_fixture_pm_types(f)]
    )

    assignees = assignee_names(db, fixtures)
    summary = _empty_counts()
    items = []
    for fixture in fixtures:
        pm = _fixture_pm(fixture, latest_map, now, tracking_start)
        if pm["state"]:
            summary[pm["state"]] += 1
        items.append({**_serialize_fixture(fixture, assignees), "pm": pm})

    _mark_fixed_issues(db, items)
    summary["total"] = len(fixtures)
    summary["pm_applicable"] = sum(1 for item in items if item["pm"]["state"])
    return {
        "summary": summary,
        "fixtures": items,
        "tracking_start": tracking_start,
    }


@router.get("/my-fixtures")
def get_my_pm_fixtures(request: Request, db: Session = Depends(get_db)):
    """Fixtures a Super Admin assigned to the signed-in employee, most urgent first."""
    employee_id = employee_id_from_token(get_current_user(request))
    fixtures = (
        db.query(models.Fixture)
        .filter(models.Fixture.pm_assigned_employee_id == employee_id)
        .order_by(models.Fixture.project_name, models.Fixture.test_area, models.Fixture.fixture_name)
        .all()
    )
    now = datetime.now(timezone.utc)
    tracking_start = _pm_tracking_start(db)
    latest_map = _latest_pm_records(
        db, [f.fixture_id for f in fixtures if resolve_fixture_pm_types(f)]
    )
    assignees = assignee_names(db, fixtures)

    summary = _empty_counts()
    items = []
    for fixture in fixtures:
        pm = _fixture_pm(fixture, latest_map, now, tracking_start)
        if pm["state"]:
            summary[pm["state"]] += 1
        items.append({**_serialize_fixture(fixture, assignees), "pm": pm})

    _mark_fixed_issues(db, items)

    def urgency(item):
        days = item["pm"]["days_until_due"]
        return (STATE_RANK.get(item["pm"]["state"], 9), days if days is not None else math.inf)

    items.sort(key=urgency)
    summary["total"] = len(items)
    return {"summary": summary, "fixtures": items, "tracking_start": tracking_start}


def _all_pm_fixtures(db: Session, now: datetime) -> tuple[list[tuple], datetime | None]:
    """[(fixture, pm)] for every fixture in a PM test area, plus the tracking start."""
    fixtures = db.query(models.Fixture).filter(_pm_test_area_filter()).all()
    tracking_start = _pm_tracking_start(db)
    latest_map = _latest_pm_records(db, [f.fixture_id for f in fixtures])
    items = []
    for fixture in fixtures:
        pm = _fixture_pm(fixture, latest_map, now, tracking_start)
        if pm["state"]:
            items.append((fixture, pm))
    return items, tracking_start


@router.get("/reminders")
def get_pm_reminders(db: Session = Depends(get_db)):
    """Overdue / due-soon PM counts (per fixture + PM type) for header and dashboard reminders."""
    now = datetime.now(timezone.utc)
    items, tracking_start = _all_pm_fixtures(db, now)

    by_pm_type = {
        pm_type: {"label": label, "overdue": 0, "due_soon": 0}
        for pm_type, label in PM_TYPE_LABELS.items()
    }
    overdue_fixtures = 0
    due_soon_fixtures = 0
    by_project: dict[str, dict] = {}
    for fixture, pm in items:
        project_name = fixture.project_name or "—"
        project_row = by_project.setdefault(
            project_name,
            {"project": project_name, "overdue_fixtures": 0, "due_soon_fixtures": 0},
        )
        if pm["state"] == "overdue":
            overdue_fixtures += 1
            project_row["overdue_fixtures"] += 1
        elif pm["state"] == "due_soon":
            due_soon_fixtures += 1
            project_row["due_soon_fixtures"] += 1
        for pm_type, entry in pm["status"].items():
            if entry["state"] in ("overdue", "due_soon"):
                by_pm_type[pm_type][entry["state"]] += 1

    by_pm_type = {k: v for k, v in by_pm_type.items() if v["overdue"] or v["due_soon"]}
    return {
        "overdue": sum(v["overdue"] for v in by_pm_type.values()),
        "due_soon": sum(v["due_soon"] for v in by_pm_type.values()),
        "overdue_fixtures": overdue_fixtures,
        "due_soon_fixtures": due_soon_fixtures,
        "by_project": sorted(
            (row for row in by_project.values() if row["overdue_fixtures"] or row["due_soon_fixtures"]),
            key=lambda row: (-row["overdue_fixtures"], -row["due_soon_fixtures"], row["project"].lower()),
        ),
        "by_pm_type": by_pm_type,
        "tracking_start": tracking_start,
    }


@router.get("/summary")
def get_pm_summary(db: Session = Depends(get_db)):
    """PM compliance across all PM-applicable fixtures, grouped by project and test area."""
    now = datetime.now(timezone.utc)
    items, tracking_start = _all_pm_fixtures(db, now)

    totals = {**_empty_counts(), "fixtures": 0}
    by_pm_type: dict[str, dict] = {}
    locations: dict[tuple, dict] = {}
    attention = []
    for fixture, pm in items:
        for pm_type, entry in pm["status"].items():
            type_counts = by_pm_type.setdefault(
                pm_type, {"label": entry["label"], "fixtures": 0, **_empty_counts()}
            )
            type_counts["fixtures"] += 1
            type_counts[entry["state"]] += 1

        key = (fixture.project_name, fixture.test_area)
        location = locations.setdefault(
            key,
            {
                "project_name": fixture.project_name,
                "test_area": fixture.test_area,
                "fixtures": 0,
                **_empty_counts(),
            },
        )
        location["fixtures"] += 1
        location[pm["state"]] += 1
        totals["fixtures"] += 1
        totals[pm["state"]] += 1

        if pm["state"] in ("overdue", "due_soon"):
            attention.append({**_serialize_fixture(fixture), "pm": pm})

    attention.sort(key=lambda item: item["pm"]["days_until_due"])

    record_model = models.FixturePMRecord
    week_ago = now - timedelta(days=7)
    recent_query = db.query(func.count(record_model.pm_id)).filter(
        record_model.performed_at >= week_ago, _active_records()
    )
    completed_last_7_days = recent_query.scalar() or 0
    failed_last_7_days = recent_query.filter(record_model.overall_result == "failed").scalar() or 0

    # Raw timestamps so the browser can bucket them by its own local day.
    completed_14_days = [
        {"performed_at": performed_at, "failed": overall_result == "failed"}
        for performed_at, overall_result in db.query(record_model.performed_at, record_model.overall_result)
        .filter(record_model.performed_at >= now - timedelta(days=14), _active_records())
        .all()
    ]

    open_issues = (
        db.query(func.count(models.PMIssue.issue_id)).filter(models.PMIssue.status == "open").scalar() or 0
    )

    top_technicians = [
        {"name": name or "Unknown", "count": count}
        for name, count in db.query(models.Employee.employee_name, func.count(record_model.pm_id))
        .select_from(record_model)
        .outerjoin(models.Employee, record_model.performed_by_employee_id == models.Employee.employee_id)
        .filter(record_model.performed_at >= week_ago, _active_records())
        .group_by(record_model.performed_by_employee_id, models.Employee.employee_name)
        .order_by(func.count(record_model.pm_id).desc())
        .limit(5)
        .all()
    ]

    return {
        "totals": totals,
        "by_pm_type": by_pm_type,
        "completed_last_7_days": completed_last_7_days,
        "failed_last_7_days": failed_last_7_days,
        "completed_14_days": completed_14_days,
        "top_technicians_7_days": top_technicians,
        "locations": sorted(
            locations.values(), key=lambda loc: (loc["project_name"] or "", loc["test_area"] or "")
        ),
        "attention": attention[:10],
        "open_issues": open_issues,
        "tracking_start": tracking_start,
    }


@router.get("/recent")
def get_recent_pm_records(
    limit: int = Query(10, ge=1, le=50),
    project: str | None = None,
    db: Session = Depends(get_db),
):
    query = (
        db.query(models.FixturePMRecord, models.Employee.employee_name, models.Fixture.fixture_name)
        .outerjoin(
            models.Employee,
            models.FixturePMRecord.performed_by_employee_id == models.Employee.employee_id,
        )
        .outerjoin(models.Fixture, models.FixturePMRecord.fixture_id == models.Fixture.fixture_id)
        .filter(_active_records())
    )
    if project:
        query = query.filter(models.FixturePMRecord.project_name == project)

    rows = query.order_by(models.FixturePMRecord.performed_at.desc()).limit(limit).all()
    return [
        {**_serialize_record(record, employee_name), "fixture_name": fixture_name}
        for record, employee_name, fixture_name in rows
    ]


@router.get("/records")
def list_all_pm_records(
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    pm_type: str | None = None,
    project: str | None = None,
    test_area: str | None = None,
    result: str | None = None,
    q: str | None = None,
    employee_id: int | None = None,
    include_voided: bool = False,
    limit: int = Query(25, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    """Completed PM log across all fixtures (newest first) with filters and paging."""
    record_model = models.FixturePMRecord
    query = (
        db.query(
            record_model,
            models.Employee.employee_name,
            models.Fixture.fixture_name,
            models.Fixture.production_line,
        )
        .outerjoin(models.Employee, record_model.performed_by_employee_id == models.Employee.employee_id)
        .outerjoin(models.Fixture, record_model.fixture_id == models.Fixture.fixture_id)
    )
    if not include_voided:
        query = query.filter(_active_records())
    if employee_id:
        query = query.filter(record_model.performed_by_employee_id == employee_id)
    if date_from:
        query = query.filter(record_model.performed_at >= _as_utc(date_from))
    if date_to:
        query = query.filter(record_model.performed_at < _as_utc(date_to))
    if pm_type:
        query = query.filter(record_model.pm_type == pm_type.strip().lower())
    if project:
        query = query.filter(record_model.project_name == project)
    if test_area:
        query = query.filter(record_model.test_area == test_area)
    if result:
        query = query.filter(record_model.overall_result == result.strip().lower())
    if q and q.strip():
        from ..utils.fixture_search import fixture_search_filter

        query = query.filter(fixture_search_filter(q, models.Fixture, models.Employee.employee_name))

    total = query.count()
    failed = query.filter(record_model.overall_result == "failed").count()
    rows = query.order_by(record_model.performed_at.desc()).offset(offset).limit(limit).all()
    return {
        "total": total,
        "failed": failed,
        "records": [
            {
                **_serialize_record(record, employee_name),
                "fixture_name": fixture_name,
                "production_line": production_line,
            }
            for record, employee_name, fixture_name, production_line in rows
        ],
    }


@router.get("/fixtures/{fixture_id}/pm-records")
def list_pm_records(fixture_id: int, pm_type: str | None = None, db: Session = Depends(get_db)):
    _get_fixture_or_404(db, fixture_id)

    query = (
        db.query(models.FixturePMRecord, models.Employee.employee_name)
        .outerjoin(
            models.Employee,
            models.FixturePMRecord.performed_by_employee_id == models.Employee.employee_id,
        )
        .filter(models.FixturePMRecord.fixture_id == fixture_id)
    )
    if pm_type:
        query = query.filter(models.FixturePMRecord.pm_type == pm_type.strip().lower())

    rows = query.order_by(models.FixturePMRecord.performed_at.desc()).all()
    parts = _parts_by_pm(db, [record.pm_id for record, _ in rows])
    return [
        {**_serialize_record(record, name), "parts": parts.get(record.pm_id, [])}
        for record, name in rows
    ]


@router.get("/fixtures/{fixture_id}/pm-status")
def get_pm_status(fixture_id: int, db: Session = Depends(get_db)):
    fixture = _get_fixture_or_404(db, fixture_id)
    now = datetime.now(timezone.utc)
    pm = _fixture_pm(fixture, _latest_pm_records(db, [fixture_id]), now, _pm_tracking_start(db))
    paused_by = None
    if fixture.pm_paused and fixture.pm_paused_by_employee_id:
        paused_by = (
            db.query(models.Employee.employee_name)
            .filter(models.Employee.employee_id == fixture.pm_paused_by_employee_id)
            .scalar()
        )
    assignment = _serialize_fixture(fixture, assignee_names(db, [fixture]))
    return {
        "fixture_id": fixture_id,
        "applicable": bool(pm["pm_types"]),
        "paused": bool(fixture.pm_paused),
        "pause_reason": fixture.pm_pause_reason,
        "paused_at": fixture.pm_paused_at,
        "paused_by": paused_by,
        "assigned_employee_id": assignment["pm_assigned_employee_id"],
        "assigned_to": assignment["pm_assigned_to"],
        "assigned_at": assignment["pm_assigned_at"],
        "assigned_by": assignment["pm_assigned_by"],
        **pm,
    }


@router.post("/board-test-screenshot")
async def upload_board_test_screenshot(
    request: Request,
    file: UploadFile = File(...),
):
    """Upload a screenshot of the board test record (editors)."""
    require_editor(request)
    upload_dir = _board_screenshots_dir()
    upload_dir.mkdir(parents=True, exist_ok=True)

    file_extension = Path(file.filename or "").suffix.lower()
    if file_extension not in BOARD_SCREENSHOT_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type. Allowed: {', '.join(sorted(BOARD_SCREENSHOT_EXTENSIONS))}",
        )

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(data) > MAX_BOARD_SCREENSHOT_BYTES:
        raise HTTPException(status_code=400, detail="Screenshot must be 8 MB or smaller")

    safe_filename = f"{uuid.uuid4().hex}{file_extension}"
    file_path = upload_dir / safe_filename
    try:
        with open(file_path, "wb") as buffer:
            buffer.write(data)
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Failed to save screenshot: {exc}") from None

    image_url = f"/uploads/board_test_screenshots/{safe_filename}"
    return {"image_url": image_url, "filename": safe_filename}


@router.post("/fixtures/{fixture_id}/pm-records", status_code=201)
def create_pm_record(
    fixture_id: int,
    payload: PMRecordCreate,
    request: Request,
    db: Session = Depends(get_db),
):
    user = require_editor(request)
    employee_id = employee_id_from_token(user)
    fixture = _get_fixture_or_404(db, fixture_id)

    pm_type = payload.pm_type.strip().lower()
    label = PM_TYPE_LABELS.get(pm_type, pm_type)
    allowed = recordable_pm_types(fixture)
    if pm_type not in allowed:
        raise HTTPException(
            status_code=400,
            detail=f"{label} is not available for this fixture",
        )
    checklist = get_checklist(
        pm_type,
        fixture.test_area,
        db,
        project_name=fixture.project_name,
        allow_borrow=bool(getattr(fixture, "pm_cadence_override", None)),
    )
    if not checklist:
        raise HTTPException(
            status_code=400,
            detail=f"{label} is not configured for test area '{fixture.test_area}'",
        )
    if not checklist["items"]:
        raise HTTPException(
            status_code=400,
            detail="Add tasks to the customized checklist and save it before recording this PM.",
        )

    expected_ids = {item["id"] for item in checklist["items"]}
    submitted = {}
    for entry in payload.results:
        if entry.item_id not in expected_ids:
            raise HTTPException(status_code=400, detail=f"Unknown checklist item '{entry.item_id}'")
        result = entry.result.strip().lower()
        if result not in RESULT_VALUES:
            raise HTTPException(status_code=400, detail=f"Invalid result '{entry.result}'")
        submitted[entry.item_id] = result

    if expected_ids - submitted.keys():
        raise HTTPException(status_code=400, detail="Every checklist item needs a result")

    has_failure = "failed" in submitted.values()
    notes = (payload.notes or "").strip()
    if has_failure and not notes:
        raise HTTPException(status_code=400, detail="Notes are required when any item failed")

    details = {}
    if checklist["requires_details"]:
        details = {field: clean_detail(field, getattr(payload, field)) for field in DETAIL_FIELDS}
        missing = [label for field, label in DETAIL_FIELDS.items() if details[field] is None]
        if missing:
            raise HTTPException(status_code=400, detail=f"Please fill in: {', '.join(missing)}")

    board_serial = (payload.board_serial_number or "").strip() or None
    board_gpn = (payload.board_gpn or "").strip() or None
    board_status = (payload.board_test_status or "").strip().lower() or None
    board_shot = (payload.board_test_screenshot_url or "").strip() or None
    if board_status is not None and board_status not in BOARD_TEST_STATUSES:
        raise HTTPException(status_code=400, detail="Board test status must be Pass or Fail")
    if board_shot and not board_shot.startswith("/uploads/board_test_screenshots/"):
        raise HTTPException(status_code=400, detail="Invalid board test screenshot")
    board_missing = []
    if checklist.get("requires_board", True):
        if not board_serial:
            board_missing.append("Board serial number")
        if not board_gpn:
            board_missing.append("GPN number")
        if not board_status:
            board_missing.append("Board Pass/Fail status")
        if not board_shot:
            board_missing.append("Screenshot of the board test record")
    if board_missing:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Board validation required before release: {', '.join(board_missing)}. "
                "If those fields are missing on this page, press Ctrl+F5 (Mac: Cmd+Shift+R) to reload MMIS, then fill Board validation and submit again."
            ),
        )
    # Pass or Fail both save the PM record; Fail is kept for history / follow-up.

    if not payload.confirm_duplicate:
        window_start = datetime.now(timezone.utc) - timedelta(hours=PM_DUPLICATE_WINDOW_HOURS)
        duplicate = (
            db.query(models.FixturePMRecord.pm_id)
            .filter(
                models.FixturePMRecord.fixture_id == fixture_id,
                models.FixturePMRecord.pm_type == pm_type,
                models.FixturePMRecord.performed_at >= window_start,
                _active_records(),
            )
            .first()
        )
        if duplicate:
            raise HTTPException(
                status_code=409,
                detail=(
                    f"{label} was already recorded for this fixture in the last "
                    f"{PM_DUPLICATE_WINDOW_HOURS} hours."
                ),
            )

    performed = [
        {
            "item_id": item["id"],
            "section": item["section"],
            "task": item["task"],
            "result": submitted[item["id"]],
        }
        for item in checklist["items"]
    ]

    part_quantities: dict[int, int] = {}
    for part in payload.parts:
        if part.quantity <= 0:
            raise HTTPException(status_code=400, detail="Part quantity must be greater than 0")
        part_quantities[part.item_id] = part_quantities.get(part.item_id, 0) + part.quantity
    if len(part_quantities) > MAX_PARTS_PER_PM:
        raise HTTPException(status_code=400, detail=f"At most {MAX_PARTS_PER_PM} different parts per PM")

    # Lock stock rows (in id order to avoid deadlocks) and check availability before writing anything.
    items = {}
    for item_id in sorted(part_quantities):
        item = (
            db.query(models.Inventory)
            .filter(models.Inventory.item_id == item_id)
            .with_for_update()
            .first()
        )
        if not item:
            raise HTTPException(status_code=404, detail=f"Inventory item {item_id} not found")
        if (item.item_current_quantity or 0) < part_quantities[item_id]:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Not enough stock for {item.item_name}: available {item.item_current_quantity or 0}, "
                    f"needed {part_quantities[item_id]}. Use the Request page to pull stock from another project."
                ),
            )
        items[item_id] = item

    record = models.FixturePMRecord(
        fixture_id=fixture_id,
        pm_type=pm_type,
        overall_result="failed" if has_failure else "passed",
        checklist_results=json.dumps(performed),
        notes=notes or None,
        parts_replaced=(payload.parts_replaced or "").strip() or None,
        indysoft_recorded=payload.indysoft_recorded,
        project_name=fixture.project_name,
        test_area=fixture.test_area,
        performed_by_employee_id=employee_id,
        board_serial_number=board_serial,
        board_gpn=board_gpn,
        board_test_status=board_status,
        board_test_screenshot_url=board_shot,
        **details,
    )
    db.add(record)
    db.flush()

    for item_id, qty in part_quantities.items():
        item = items[item_id]
        item.item_current_quantity -= qty
        db.add(
            models.Transaction(
                item_id=item_id,
                employee_id=employee_id,
                fixture_id=fixture_id,
                quantity_used=qty,
                transaction_type="request",
                remarks=f"Used in {label} (PM #{record.pm_id})",
                test_area=item.test_area,
                project_name=item.project_name,
                pm_id=record.pm_id,
            )
        )

    _sync_issues(db, record, performed, employee_id, label)

    from ..utils.pm_ticket_kpi import create_pm_completion_ticket

    create_pm_completion_ticket(db, record, fixture)

    db.commit()
    db.refresh(record)

    employee = db.query(models.Employee).filter(models.Employee.employee_id == employee_id).first()
    return {
        **_serialize_record(record, employee.employee_name if employee else None),
        "parts": _parts_by_pm(db, [record.pm_id]).get(record.pm_id, []),
    }


ISSUES_LINK = "/dashboard/maintenance/dashboard?tab=issues"


def _mark_fixed_issues(db: Session, items: list) -> None:
    """A failed PM stays failed in history. Once its issues are fixed, the list says Fixed."""
    fixture_ids = [item.get("fixture_id") for item in items if item.get("fixture_id")]
    if not fixture_ids:
        return
    open_keys = set(
        db.query(models.PMIssue.fixture_id, models.PMIssue.pm_type)
        .filter(
            models.PMIssue.fixture_id.in_(fixture_ids),
            models.PMIssue.status == "open",
        )
        .all()
    )
    for item in items:
        status = (item.get("pm") or {}).get("status") or {}
        fixture_id = item.get("fixture_id")
        for pm_type, entry in status.items():
            if entry.get("last_result") == "failed" and (fixture_id, pm_type) not in open_keys:
                entry["issue_fixed"] = True


def _issue_actor_name(db: Session, actor_id: int | None) -> str:
    if not actor_id:
        return "Someone"
    actor = db.query(models.Employee).filter(models.Employee.employee_id == actor_id).first()
    return actor.employee_name if actor and actor.employee_name else "Someone"


def notify_pm_issue(
    db: Session,
    fixture,
    actor_id: int | None,
    title: str,
    message: str,
    kind: str = "pm_issue",
    also: list[int] | None = None,
) -> int:
    """Notify Super Admins, the assigned user, and anyone else involved. Skips whoever just did it."""
    recipients = set(also or [])
    if fixture and fixture.pm_assigned_employee_id:
        recipients.add(fixture.pm_assigned_employee_id)
    admins = (
        db.query(models.Employee.employee_id, models.Employee.employee_access_level)
        .filter(models.Employee.employee_active.is_(True))
        .all()
    )
    for employee_id, role in admins:
        if is_super_admin(role):
            recipients.add(employee_id)
    recipients.discard(None)
    recipients.discard(actor_id)
    for employee_id in recipients:
        notify(db, employee_id, kind, title, message, ISSUES_LINK)
    return len(recipients)


def _sync_issues(db: Session, record, performed: list[dict], employee_id: int | None, label: str):
    """Open an issue per failed task; close open issues for tasks that passed this time."""
    passed_ids = [item["item_id"] for item in performed if item["result"] == "passed"]
    if passed_ids:
        now = datetime.now(timezone.utc)
        open_issues = (
            db.query(models.PMIssue)
            .filter(
                models.PMIssue.fixture_id == record.fixture_id,
                models.PMIssue.status == "open",
                models.PMIssue.item_id.in_(passed_ids),
            )
            .all()
        )
        for issue in open_issues:
            issue.status = "resolved"
            issue.resolved_at = now
            issue.resolved_by_employee_id = employee_id
            issue.resolution_note = f"Passed in {label} (PM #{record.pm_id})"
        if open_issues:
            fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == record.fixture_id).first()
            finder_ids = [
                row[0]
                for row in db.query(models.FixturePMRecord.performed_by_employee_id)
                .filter(models.FixturePMRecord.pm_id.in_({issue.pm_id for issue in open_issues}))
                .all()
                if row[0]
            ]
            tasks = "; ".join(issue.task for issue in open_issues[:4])
            actor = _issue_actor_name(db, employee_id)
            name = fixture.fixture_name if fixture else "the fixture"
            notify_pm_issue(
                db,
                fixture,
                employee_id,
                "PM issue fixed",
                f"{actor} passed {tasks} on {name} in {label}. The issue is fixed. The original PM stays in history.",
                kind="pm_fixed",
                also=finder_ids,
            )

    opened = []
    for item in performed:
        if item["result"] != "failed":
            continue
        already_open = (
            db.query(models.PMIssue.issue_id)
            .filter(
                models.PMIssue.fixture_id == record.fixture_id,
                models.PMIssue.status == "open",
                models.PMIssue.item_id == item["item_id"],
            )
            .first()
        )
        if already_open:
            continue
        issue = models.PMIssue(
            pm_id=record.pm_id,
            fixture_id=record.fixture_id,
            pm_type=record.pm_type,
            item_id=item["item_id"],
            task=item["task"],
            status="open",
        )
        db.add(issue)
        opened.append(issue)
    if opened:
        fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == record.fixture_id).first()
        actor = _issue_actor_name(db, employee_id)
        name = fixture.fixture_name if fixture else "the fixture"
        tasks = "; ".join(issue.task for issue in opened[:4])
        notify_pm_issue(
            db,
            fixture,
            employee_id,
            "PM issue opened",
            f"{actor} failed {tasks} on {name} during {label}. It stays open until someone marks it fixed or a later PM passes it.",
            kind="pm_issue",
        )


@router.get("/pm-records/{pm_id}/pdf")
def download_pm_record_pdf(
    pm_id: int,
    request: Request,
    tz: str | None = Query(None, description="IANA time zone for the printed date, e.g. America/Chicago"),
    db: Session = Depends(get_db),
):
    get_current_user(request)
    row = (
        db.query(models.FixturePMRecord, models.Employee.employee_name)
        .outerjoin(
            models.Employee,
            models.FixturePMRecord.performed_by_employee_id == models.Employee.employee_id,
        )
        .filter(models.FixturePMRecord.pm_id == pm_id)
        .first()
    )
    if not row:
        raise HTTPException(status_code=404, detail="PM record not found")
    record, employee_name = row
    fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == record.fixture_id).first()

    # Imported lazily so a missing reportlab install only disables PDF export, not the whole API.
    try:
        from ..utils.pm_pdf import build_pm_record_pdf
    except ImportError:
        raise HTTPException(
            status_code=503,
            detail="PDF export is not installed on the server (pip install -r requirements.txt).",
        )

    record_data = {
        **_serialize_record(record, employee_name),
        "parts": _parts_by_pm(db, [record.pm_id]).get(record.pm_id, []),
    }
    pdf = build_pm_record_pdf(record_data, fixture, tz, db)

    fixture_label = fixture.fixture_name if fixture else f"fixture_{record.fixture_id}"
    performed = _as_utc(record.performed_at)
    date_part = performed.strftime("%Y-%m-%d") if performed else "undated"
    filename = re.sub(r"[^A-Za-z0-9._-]+", "_", f"PM_{fixture_label}_{record.pm_type}_{date_part}.pdf")
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/fixtures/{fixture_id}/spare-parts")
def get_spare_parts_history(fixture_id: int, db: Session = Depends(get_db)):
    """Items requested for (or returned from) this fixture."""
    _get_fixture_or_404(db, fixture_id)

    rows = (
        db.query(
            models.Transaction.transaction_id,
            models.Transaction.transaction_type,
            models.Transaction.quantity_used,
            models.Transaction.remarks,
            models.Transaction.created_at,
            models.Transaction.pm_id,
            models.Inventory.item_id,
            models.Inventory.item_name,
            models.Inventory.item_part_number,
            models.Inventory.item_description,
            models.Employee.employee_name,
        )
        .outerjoin(models.Inventory, models.Transaction.item_id == models.Inventory.item_id)
        .outerjoin(models.Employee, models.Transaction.employee_id == models.Employee.employee_id)
        .filter(
            models.Transaction.fixture_id == fixture_id,
            func.lower(models.Transaction.transaction_type).in_(["request", "return"]),
        )
        .order_by(models.Transaction.created_at.desc())
        .all()
    )

    return [
        {
            "transaction_id": row.transaction_id,
            "transaction_type": (row.transaction_type or "").lower(),
            "quantity": row.quantity_used,
            "remarks": clean_remarks(row.remarks),
            "created_at": row.created_at,
            "pm_id": row.pm_id,
            "item_id": row.item_id,
            "item_name": row.item_name,
            "item_part_number": row.item_part_number,
            "item_description": row.item_description,
            "employee_name": row.employee_name,
        }
        for row in rows
    ]
