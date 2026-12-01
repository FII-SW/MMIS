"""Shared fixture naming categories (V3AD, V2AD, …) stored in app_settings."""
from __future__ import annotations

import json
import re

from fastapi import HTTPException
from sqlalchemy.orm import Session

from .. import models

SETTING_KEY = "fixture_categories"
DEFAULT_CATEGORIES = ["V3AD", "V2AD", "V4AE"]
_TOKEN_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$")


def normalize_category(value: str | None) -> str:
    text = str(value or "").strip().replace(" ", "_")
    text = re.sub(r"_+", "_", text).strip("_")
    return text


def validate_category(value: str | None) -> str:
    text = normalize_category(value)
    if not text:
        raise HTTPException(status_code=400, detail="Category name is required.")
    if not _TOKEN_RE.match(text):
        raise HTTPException(
            status_code=400,
            detail="Category must be letters, numbers, underscore, or hyphen (max 40).",
        )
    return text


def _read_custom(db: Session) -> list[str]:
    row = db.query(models.AppSetting).filter(models.AppSetting.key == SETTING_KEY).first()
    if not row or not row.value:
        return []
    try:
        data = json.loads(row.value)
    except (TypeError, ValueError, json.JSONDecodeError):
        return []
    if not isinstance(data, list):
        return []
    out = []
    seen = set()
    for item in data:
        name = normalize_category(item)
        key = name.lower()
        if not name or key in seen:
            continue
        seen.add(key)
        out.append(name)
    return out


def _write_custom(db: Session, categories: list[str], employee_id: int | None = None) -> None:
    payload = json.dumps(categories)
    row = db.query(models.AppSetting).filter(models.AppSetting.key == SETTING_KEY).first()
    if row is None:
        row = models.AppSetting(key=SETTING_KEY)
        db.add(row)
    row.value = payload
    if employee_id is not None:
        row.updated_by_employee_id = employee_id


def list_catalog_categories(db: Session) -> list[str]:
    """Defaults + categories added in the UI (not fixture-only values)."""
    custom = _read_custom(db)
    merged = []
    seen = set()
    for name in [*DEFAULT_CATEGORIES, *custom]:
        key = name.lower()
        if key in seen:
            continue
        seen.add(key)
        merged.append(name)
    return merged


def list_all_category_options(db: Session) -> list[str]:
    """Catalog + distinct categories already used on fixtures."""
    merged = list_catalog_categories(db)
    seen = {n.lower() for n in merged}
    if hasattr(models.Fixture, "category"):
        rows = (
            db.query(models.Fixture.category)
            .filter(models.Fixture.category.isnot(None), models.Fixture.category != "")
            .distinct()
            .all()
        )
        for (raw,) in rows:
            name = normalize_category(raw)
            key = name.lower()
            if name and key not in seen:
                seen.add(key)
                merged.append(name)
    return sorted(merged, key=str.lower)


def add_category(db: Session, raw: str, employee_id: int | None = None) -> str:
    name = validate_category(raw)
    catalog = list_catalog_categories(db)
    if any(c.lower() == name.lower() for c in catalog):
        return next(c for c in catalog if c.lower() == name.lower())
    custom = _read_custom(db)
    if not any(c.lower() == name.lower() for c in custom):
        custom.append(name)
        custom.sort(key=str.lower)
        _write_custom(db, custom, employee_id=employee_id)
    return name


def remove_category(db: Session, raw: str, employee_id: int | None = None) -> str:
    name = validate_category(raw)
    if any(c.lower() == name.lower() for c in DEFAULT_CATEGORIES):
        raise HTTPException(status_code=400, detail="Built-in categories cannot be removed.")
    custom = _read_custom(db)
    next_custom = [c for c in custom if c.lower() != name.lower()]
    if len(next_custom) == len(custom):
        raise HTTPException(status_code=404, detail="Category is not in the shared list.")
    _write_custom(db, next_custom, employee_id=employee_id)
    return name


def is_default_category(name: str) -> bool:
    return any(c.lower() == normalize_category(name).lower() for c in DEFAULT_CATEGORIES)
