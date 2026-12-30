# backend/app/routes/pm_report.py
"""Preventive maintenance report: PMs passed / failed and PMs overdue, per day, week or month."""
import bisect
import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from .. import models
from ..database import get_db
from ..utils.auth_deps import get_current_user
from ..utils.roles import is_admin
from ..utils.pm_checklists import PM_COVERS, PM_TYPE_LABELS, get_pm_types, resolve_fixture_pm_types
from ..utils.fixture_lifecycle import pm_active_sql_filter
from ..utils.pm_schedule import pm_due_at
from .maintenance import (
    _active_records,
    _as_utc,
    _parts_by_pm,
    _pm_test_area_filter,
    _pm_tracking_start,
    pm_baseline,
    pm_first_interval,
)
from .pm_dashboard import _filter_options, _search_filter

router = APIRouter(prefix="/maintenance", tags=["Maintenance report"])

GROUPS = ("day", "week", "month")
RESULTS = ("all", "passed", "failed")
DEFAULT_RANGE_DAYS = 28
MAX_PERIODS = 400
RECORD_LIMIT = 5000


def _zone(name: str | None):
    if not name:
        return timezone.utc
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        return timezone.utc


def _next_boundary(local: datetime, group: str) -> datetime:
    if group == "day":
        return local + timedelta(days=1)
    if group == "week":
        return local + timedelta(days=7)
    return (local.replace(day=28) + timedelta(days=4)).replace(day=1)


def _period_label(local: datetime, group: str) -> str:
    day = f"{local:%b} {local.day}, {local.year}"
    if group == "day":
        return f"{local:%a} {day}"
    if group == "week":
        sunday = local + timedelta(days=6)
        return f"WW{local.isocalendar()[1]:02d} · {local:%b} {local.day} – {sunday:%b} {sunday.day}, {sunday.year}"
    return f"{local:%B %Y}"


def build_periods(start: datetime, end: datetime, group: str, tz) -> list[dict]:
    """Calendar periods (local midnight / Monday / 1st of month) covering [start, end), clipped to it."""
    local = start.astimezone(tz).replace(hour=0, minute=0, second=0, microsecond=0)
    if group == "week":
        local -= timedelta(days=local.weekday())
    elif group == "month":
        local = local.replace(day=1)

    periods = []
    while True:
        following = _next_boundary(local, group)
        period_start = max(start, local.astimezone(timezone.utc))
        period_end = min(end, following.astimezone(timezone.utc))
        if period_start < period_end:
            periods.append({"start": period_start, "end": period_end, "label": _period_label(local, group)})
            if len(periods) > MAX_PERIODS:
                raise HTTPException(
                    status_code=400,
                    detail=f"Too many {group}s in this range (max {MAX_PERIODS}). Pick a shorter range or a bigger grouping.",
                )
        if following.astimezone(timezone.utc) >= end:
            return periods
        local = following


def last_covering(record_times: dict, fixture_id: int, pm_type: str, at: datetime) -> datetime | None:
    """Latest record at or before `at` of this PM type or one that covers it (biweekly covers weekly)."""
    covering = [pm_type] + [other for other, covered in PM_COVERS.items() if pm_type in covered]
    last = None
    for kind in covering:
        times = record_times.get((fixture_id, kind), [])
        index = bisect.bisect_right(times, at)
        if index and (last is None or times[index - 1] > last):
            last = times[index - 1]
    return last


def overdue_at(pairs: list[tuple], record_times: dict, at: datetime) -> list[tuple]:
    """
    pairs: (fixture, pm_type, baseline) or (fixture, pm_type, baseline, first_interval).
    Returns (fixture, pm_type, due_at, last_at) for every PM whose due date had passed at `at`,
    using the same due-date rule as the live PM status.
    """
    overdue = []
    for pair in pairs:
        fixture, pm_type, baseline = pair[:3]
        first_interval = pair[3] if len(pair) > 3 else True
        if baseline is None or baseline > at:
            continue
        last = last_covering(record_times, fixture.fixture_id, pm_type, at)
        due = pm_due_at(pm_type, last, baseline, first_interval=first_interval)
        if due < at:
            overdue.append((fixture, pm_type, due, last))
    return overdue


def _failed_tasks(record: models.FixturePMRecord) -> list[str]:
    try:
        checklist = json.loads(record.checklist_results or "[]")
    except (TypeError, ValueError):
        return []
    return [item.get("task", "") for item in checklist if item.get("result") == "failed"]


def _counts(records: list[dict]) -> dict:
    failed = sum(1 for record in records if record["overall_result"] == "failed")
    completed = len(records)
    return {
        "completed": completed,
        "passed": completed - failed,
        "failed": failed,
        "pass_rate": round((completed - failed) * 100 / completed) if completed else None,
    }


def _requester_is_admin(request: Request | None) -> bool:
    """Per-person numbers are only shown to admins and Super Admins."""
    if request is None:
        return False
    try:
        return is_admin(get_current_user(request).get("role"))
    except HTTPException:
        return False


def _by_person(db, stats: list[dict], fixtures, overdue_rows: list[dict]) -> list[dict]:
    """PMs each person completed in the range, plus the fixtures assigned to them and how many are overdue."""
    people: dict[int, dict] = {}

    def person(employee_id: int) -> dict:
        return people.setdefault(
            employee_id,
            {"employee_id": employee_id, "records": [], "assigned_fixtures": 0, "overdue": 0, "overdue_fixtures": set()},
        )

    for r in stats:
        if r["employee_id"]:
            person(r["employee_id"])["records"].append(r)
    for fixture in fixtures:
        if fixture.pm_assigned_employee_id:
            person(fixture.pm_assigned_employee_id)["assigned_fixtures"] += 1
    for row in overdue_rows:
        if row["assigned_employee_id"]:
            entry = person(row["assigned_employee_id"])
            entry["overdue"] += 1
            entry["overdue_fixtures"].add(row["fixture_id"])
    if not people:
        return []

    employees = {
        e.employee_id: e
        for e in db.query(models.Employee).filter(models.Employee.employee_id.in_(list(people))).all()
    }
    rows = []
    for employee_id, entry in people.items():
        emp = employees.get(employee_id)
        assigned = entry["assigned_fixtures"]
        rows.append(
            {
                "employee_id": employee_id,
                "employee_name": emp.employee_name if emp else "Unknown",
                "employee_designation": emp.employee_designation if emp else None,
                "active": bool(emp and emp.employee_active is not False),
                **_counts(entry["records"]),
                "fixtures_serviced": len({r["fixture_id"] for r in entry["records"]}),
                "assigned_fixtures": assigned,
                "overdue": entry["overdue"],
                "overdue_fixtures": len(entry["overdue_fixtures"]),
                "assigned_on_track": (
                    round((assigned - len(entry["overdue_fixtures"])) * 100 / assigned) if assigned else None
                ),
            }
        )
    rows.sort(key=lambda r: (-r["completed"], -r["assigned_fixtures"], r["employee_name"].lower()))
    return rows


@router.get("/report")
def get_pm_report(
    request: Request,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    group_by: str = "week",
    project: str | None = None,
    test_area: str | None = None,
    pm_type: str | None = None,
    result: str = "all",
    q: str | None = None,
    tz: str | None = None,
    db: Session = Depends(get_db),
):
    """
    PMs completed / passed / failed inside [date_from, date_to), grouped by local day, week or month,
    plus the PMs that were overdue at the end of each period (currently paused fixtures excluded).
    """
    now = datetime.now(timezone.utc)
    group_by = (group_by or "week").strip().lower()
    if group_by not in GROUPS:
        raise HTTPException(status_code=400, detail=f"group_by must be one of {', '.join(GROUPS)}")
    result = (result or "all").strip().lower()
    if result not in RESULTS:
        raise HTTPException(status_code=400, detail=f"result must be one of {', '.join(RESULTS)}")
    pm_type = (pm_type or "").strip().lower() or None
    if pm_type and pm_type not in PM_TYPE_LABELS:
        raise HTTPException(status_code=400, detail=f"Unknown PM type '{pm_type}'")
    range_end = _as_utc(date_to) if date_to else now
    range_start = _as_utc(date_from) if date_from else range_end - timedelta(days=DEFAULT_RANGE_DAYS)
    if range_start >= range_end:
        raise HTTPException(status_code=400, detail="'From' must be before 'To'")

    periods = build_periods(range_start, range_end, group_by, _zone(tz))

    # ----- PMs completed in range -----
    record_model = models.FixturePMRecord
    record_search = _search_filter(q, models.Employee.employee_name)

    def records_between(start: datetime, end: datetime):
        query = (
            db.query(
                record_model,
                models.Employee.employee_name,
                models.Fixture.fixture_name,
                models.Fixture.production_line,
            )
            .outerjoin(models.Fixture, record_model.fixture_id == models.Fixture.fixture_id)
            .outerjoin(models.Employee, record_model.performed_by_employee_id == models.Employee.employee_id)
            .filter(
                _active_records(),
                record_model.performed_at >= start,
                record_model.performed_at < end,
            )
        )
        if project:
            query = query.filter(record_model.project_name == project)
        if test_area:
            query = query.filter(record_model.test_area == test_area)
        if pm_type:
            query = query.filter(record_model.pm_type == pm_type)
        if result != "all":
            query = query.filter(record_model.overall_result == result)
        if record_search is not None:
            query = query.filter(record_search)
        return query

    query = records_between(range_start, range_end)

    stats = [
        {
            "performed_at": _as_utc(performed_at),
            "overall_result": overall_result,
            "pm_type": kind,
            "fixture_id": fixture_id,
            "employee_id": employee_id,
        }
        for performed_at, overall_result, kind, fixture_id, employee_id in query.with_entities(
            record_model.performed_at,
            record_model.overall_result,
            record_model.pm_type,
            record_model.fixture_id,
            record_model.performed_by_employee_id,
        ).all()
    ]
    records = [
        {
            "pm_id": record.pm_id,
            "fixture_id": record.fixture_id,
            "fixture_name": fixture_name,
            "project_name": record.project_name,
            "test_area": record.test_area,
            "production_line": line,
            "pm_type": record.pm_type,
            "label": PM_TYPE_LABELS.get(record.pm_type, record.pm_type),
            "overall_result": record.overall_result,
            "performed_at": _as_utc(record.performed_at),
            "performed_by": employee_name,
            "failed_tasks": _failed_tasks(record),
            "notes": record.notes,
            "parts_replaced": record.parts_replaced,
            "maintenance_type": record.maintenance_type,
            "activation_counter": record.activation_counter,
            "commodity_replacement": record.commodity_replacement,
            "downtime_minutes": record.downtime_minutes,
        }
        for record, employee_name, fixture_name, line in query.order_by(record_model.performed_at.desc())
        .limit(RECORD_LIMIT)
        .all()
    ]
    parts = _parts_by_pm(db, [r["pm_id"] for r in records])
    for r in records:
        r["parts"] = parts.get(r["pm_id"], [])

    # ----- PM pairs that can be overdue -----
    fixture_query = db.query(models.Fixture).filter(_pm_test_area_filter(), pm_active_sql_filter(models.Fixture))
    if project:
        fixture_query = fixture_query.filter(models.Fixture.project_name == project)
    if test_area:
        fixture_query = fixture_query.filter(models.Fixture.test_area == test_area)
    fixture_search = _search_filter(q)
    if fixture_search is not None:
        fixture_query = fixture_query.filter(fixture_search)
    fixtures = fixture_query.all()
    tracking_start = _pm_tracking_start(db)

    pairs = []
    for fixture in fixtures:
        baseline = pm_baseline(fixture, tracking_start)
        first_interval = pm_first_interval(fixture, tracking_start)
        for kind in resolve_fixture_pm_types(fixture):
            if not pm_type or kind == pm_type:
                pairs.append((fixture, kind, baseline, first_interval))

    record_times: dict[tuple, list[datetime]] = {}
    fixture_ids = [f.fixture_id for f in fixtures]
    if fixture_ids:
        for fixture_id, kind, performed_at in (
            db.query(record_model.fixture_id, record_model.pm_type, record_model.performed_at)
            .filter(
                record_model.fixture_id.in_(fixture_ids),
                record_model.performed_at < range_end,
                _active_records(),
            )
            .all()
        ):
            at = _as_utc(performed_at)
            if tracking_start and at < tracking_start:
                continue
            record_times.setdefault((fixture_id, kind), []).append(at)
        for times in record_times.values():
            times.sort()

    # ----- per period -----
    stats.sort(key=lambda r: r["performed_at"])
    stat_times = [r["performed_at"] for r in stats]
    period_rows = []
    for period in periods:
        in_period = stats[
            bisect.bisect_left(stat_times, period["start"]) : bisect.bisect_left(stat_times, period["end"])
        ]
        checked_at = min(period["end"], now)
        overdue = len(overdue_at(pairs, record_times, checked_at)) if period["start"] <= now else None
        period_rows.append({**period, **_counts(in_period), "overdue": overdue, "overdue_checked_at": checked_at})

    # ----- overdue at the end of the range -----
    overdue_checked_at = min(range_end, now)
    overdue_rows = sorted(
        (
            {
                "fixture_id": fixture.fixture_id,
                "fixture_name": fixture.fixture_name,
                "project_name": fixture.project_name,
                "test_area": fixture.test_area,
                "production_line": fixture.production_line,
                "pm_type": kind,
                "label": PM_TYPE_LABELS[kind],
                "due_at": due,
                "last_performed_at": last,
                "days_overdue": (overdue_checked_at - due).days,
                "assigned_employee_id": fixture.pm_assigned_employee_id,
            }
            for fixture, kind, due, last in overdue_at(pairs, record_times, overdue_checked_at)
        ),
        key=lambda row: row["due_at"],
    )

    # ----- same-length period just before, for "vs previous" comparisons -----
    previous_start = range_start - (range_end - range_start)
    previous_results = [
        {"overall_result": overall_result}
        for (overall_result,) in records_between(previous_start, range_start)
        .with_entities(record_model.overall_result)
        .all()
    ]
    previous = {
        "date_from": previous_start,
        "date_to": range_start,
        **_counts(previous_results),
        "overdue": len(overdue_at(pairs, record_times, min(range_start, now))),
    }

    by_pm_type = []
    for kind in sorted({r["pm_type"] for r in stats} | {row["pm_type"] for row in overdue_rows}):
        by_pm_type.append(
            {
                "pm_type": kind,
                "label": PM_TYPE_LABELS.get(kind, kind),
                **_counts([r for r in stats if r["pm_type"] == kind]),
                "overdue": sum(1 for row in overdue_rows if row["pm_type"] == kind),
            }
        )

    by_person = _by_person(db, stats, fixtures, overdue_rows)
    names = {row["employee_id"]: row["employee_name"] for row in by_person}
    for row in overdue_rows:
        row["assigned_to"] = names.get(row["assigned_employee_id"])
    if not _requester_is_admin(request):
        by_person = []

    return {
        "range": {"date_from": range_start, "date_to": range_end},
        "group_by": group_by,
        "by_person": by_person,
        "totals": {
            **_counts(stats),
            "fixtures_serviced": len({r["fixture_id"] for r in stats}),
            "overdue": len(overdue_rows),
            "overdue_fixtures": len({row["fixture_id"] for row in overdue_rows}),
            "tracked_pms": len(pairs),
        },
        "overdue_checked_at": overdue_checked_at,
        "previous": previous,
        "periods": period_rows,
        "by_pm_type": by_pm_type,
        "records": records,
        "records_total": len(stats),
        "records_truncated": len(stats) > RECORD_LIMIT,
        "overdue": overdue_rows,
        "options": _filter_options(db),
        "tracking_start": tracking_start,
    }
