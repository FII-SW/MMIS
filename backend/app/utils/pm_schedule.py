"""PM due dates.

Weekly / biweekly — calendar work weeks (Mon–Sun):
  Done in a work week → next due by the end of the following work-week period.

Monthly / quarterly — rolling from the last performed date (not end of next month/quarter):
  Done on the 5th → next monthly due end of day on the 5th next month (~30 days).
  Completing early no longer pushes the next due almost two months out.

Never-done baseline — the first PM is due one full interval after the start date.
  Start 1 January → weekly due 8 January, biweekly due 15 January, monthly due 1 February.
Resume baseline — due by the end of the period that contains the resume date.
"""
import calendar
import os
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

# (calendar unit, number of units in one PM period)
PM_SCHEDULE = {
    "weekly": ("week", 1),
    "biweekly": ("week", 2),
    "monthly": ("month", 1),
    "quarterly": ("quarter", 1),
}


def _plant_zone():
    try:
        return ZoneInfo(os.getenv("MMIS_PM_TIMEZONE", "America/Chicago").strip() or "America/Chicago")
    except (ZoneInfoNotFoundError, ValueError):
        return timezone.utc


PLANT_TZ = _plant_zone()


def _unit_start(day: date, unit: str) -> date:
    if unit == "week":
        return day - timedelta(days=day.weekday())
    if unit == "month":
        return day.replace(day=1)
    return date(day.year, 3 * ((day.month - 1) // 3) + 1, 1)


def _add_units(day: date, unit: str, count: int) -> date:
    if unit == "week":
        return day + timedelta(weeks=count)
    months = count * (3 if unit == "quarter" else 1)
    years, month_index = divmod(day.month - 1 + months, 12)
    return date(day.year + years, month_index + 1, 1)


def _add_calendar_months(day: date, months: int) -> date:
    """Same day-of-month N months later (clamped to last day of shorter months)."""
    years, month_index = divmod(day.month - 1 + months, 12)
    year = day.year + years
    month = month_index + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def _end_of(day: date, tz) -> datetime:
    """Last second before local midnight starting `day`, in UTC."""
    midnight = datetime(day.year, day.month, day.day, tzinfo=tz)
    return (midnight - timedelta(seconds=1)).astimezone(timezone.utc)


def pm_due_at(
    pm_type: str,
    last: datetime | None,
    baseline: datetime | None,
    tz=None,
    first_interval: bool = True,
) -> datetime | None:
    """
    Due date for a PM type.
    last: latest (covering) PM record.
    baseline: tracking start / resume date. With no record and first_interval, the first PM
    is due one full interval after the start date. After a resume, the due date is pushed to
    the end of the resume period.
    first_interval: True for a tracking-start clock with no PM yet. False when the baseline
    is a later resume date.
    """
    tz = tz or PLANT_TZ
    unit, count = PM_SCHEDULE[pm_type]
    candidates = []
    if last is not None:
        local_last = last.astimezone(tz).date()
        if unit == "week":
            # End of the work-week period that follows the one containing `last`.
            start = _unit_start(local_last, unit)
            candidates.append(_add_units(start, unit, count + 1))
        else:
            # Monthly / quarterly: one period after the performed date (same day-of-month).
            # Using end-of-next-month made early completions look ~60 days out.
            months = count * (3 if unit == "quarter" else 1)
            anniversary = _add_calendar_months(local_last, months)
            candidates.append(anniversary + timedelta(days=1))
    if baseline is not None:
        local_baseline = baseline.astimezone(tz).date()
        if last is None and first_interval:
            # Fresh start: give the full first interval. 1 January + 14 days = 15 January.
            if unit == "week":
                candidates.append(local_baseline + timedelta(days=7 * count + 1))
            else:
                months = count * (3 if unit == "quarter" else 1)
                anniversary = _add_calendar_months(local_baseline, months)
                candidates.append(anniversary + timedelta(days=1))
        else:
            start = _unit_start(local_baseline, unit)
            candidates.append(_add_units(start, unit, count))
    return _end_of(max(candidates), tz) if candidates else None
