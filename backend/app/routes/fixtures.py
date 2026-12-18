# backend/app/routes/fixtures.py
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import or_
from sqlalchemy.orm import Session
from ..database import get_db
from .. import crud, schemas
from .. import models
from ..utils.audit import changed_fields, log_action
from ..utils.auth_deps import employee_id_from_token, require_admin, require_super_admin
from ..utils.fixture_lifecycle import (
    LIFECYCLE_ON_HOLD,
    LIFECYCLE_PRODUCTION,
    apply_lifecycle_fields,
    normalize_hold_reason,
    normalize_lifecycle_status,
)
from ..utils.fixture_categories import (
    DEFAULT_CATEGORIES as BUILTIN_FIXTURE_CATEGORIES,
    add_category,
    is_default_category,
    list_all_category_options,
    list_catalog_categories,
    remove_category,
)
from ..utils.inventory_rules import (
    IC_PROGRAMMING_LEGACY_NAME,
    IC_PROGRAMMING_PROJECT,
    is_ic_programming_project,
    normalize_project_name,
)

router = APIRouter(prefix="/fixtures", tags=["Fixtures"])

@router.get("/", response_model=list[schemas.FixtureOut])
def list_fixtures(db: Session = Depends(get_db)):
    """Return all fixtures."""
    return crud.get_all_fixtures(db)


@router.get("/filter", response_model=list[schemas.FixtureOut])
def filter_fixtures(
    project: str | None = None,
    test_area: str | None = None,
    test_areas: str | None = Query(
        None,
        description="Comma-separated test areas (e.g. FBT_Mobo,FBT_Agora) for shared spare parts.",
    ),
    db: Session = Depends(get_db),
):
    """
    Filter fixtures by project and/or test area.
    Example:
        /fixtures/filter?project=Athena
        /fixtures/filter?project=Athena&test_area=FBT_Mobo
        /fixtures/filter?project=Athena&test_areas=FBT_Mobo,FBT_Agora
    """
    query = db.query(models.Fixture)

    if project:
        if is_ic_programming_project(project):
            query = query.filter(
                models.Fixture.project_name.in_(
                    [IC_PROGRAMMING_PROJECT, IC_PROGRAMMING_LEGACY_NAME]
                )
            )
        else:
            query = query.filter(
                models.Fixture.project_name == normalize_project_name(project)
            )

    areas = [part.strip() for part in (test_areas or "").split(",") if part.strip()]
    if not areas and test_area:
        areas = [test_area.strip()]
    if len(areas) == 1:
        query = query.filter(models.Fixture.test_area == areas[0])
    elif len(areas) > 1:
        query = query.filter(models.Fixture.test_area.in_(areas))

    return query.order_by(models.Fixture.test_area, models.Fixture.fixture_name).all()


@router.get("/descriptor-options")
def fixture_descriptor_options(db: Session = Depends(get_db)):
    """Distinct manufacturers, lines, and naming categories for form suggestions."""
    def distinct_values(column):
        rows = db.query(column).filter(column.isnot(None), column != "").distinct().all()
        return sorted({row[0].strip() for row in rows if row[0] and row[0].strip()}, key=str.lower)

    return {
        "manufacturers": distinct_values(models.Fixture.manufacturer),
        "production_lines": distinct_values(models.Fixture.production_line),
        "categories": list_all_category_options(db),
        "catalog_categories": list_catalog_categories(db),
        "builtin_categories": list(BUILTIN_FIXTURE_CATEGORIES),
    }


@router.get("/categories")
def list_fixture_categories(db: Session = Depends(get_db)):
    """Shared naming categories (defaults + ones added in the UI)."""
    return {
        "categories": list_catalog_categories(db),
        "builtin": list(BUILTIN_FIXTURE_CATEGORIES),
        "all_options": list_all_category_options(db),
    }


@router.post("/categories")
def create_fixture_category(payload: dict, request: Request, db: Session = Depends(get_db)):
    """Add a naming category so it appears for everyone on New/Edit Fixture."""
    admin = require_admin(request)
    employee_id = employee_id_from_token(admin)
    name = add_category(db, payload.get("name") if isinstance(payload, dict) else None, employee_id)
    log_action(db, admin, "create", "fixture_category", None, f"Added fixture category {name}")
    db.commit()
    return {
        "name": name,
        "categories": list_catalog_categories(db),
        "all_options": list_all_category_options(db),
    }


@router.delete("/categories/{name}")
def delete_fixture_category(name: str, request: Request, db: Session = Depends(get_db)):
    """Remove a custom category from the shared list (does not rename existing fixtures)."""
    admin = require_admin(request)
    employee_id = employee_id_from_token(admin)
    if is_default_category(name):
        raise HTTPException(status_code=400, detail="Built-in categories cannot be removed.")
    removed = remove_category(db, name, employee_id)
    log_action(db, admin, "delete", "fixture_category", None, f"Removed fixture category {removed}")
    db.commit()
    return {
        "name": removed,
        "categories": list_catalog_categories(db),
        "all_options": list_all_category_options(db),
    }


# Older DBs may have these as NOT NULL — never write SQL NULL into them.
_DESCRIPTOR_EMPTY_STRING = frozenset({"asset_tag", "fixture_serial_number"})


def _normalize_descriptor_value(key: str, value) -> str | None:
    text = "" if value is None else str(value).strip()
    if text:
        return text
    return "" if key in _DESCRIPTOR_EMPTY_STRING else None


def _prepare_descriptor_values(fixture: models.Fixture, raw: dict) -> dict:
    """Normalize descriptor patch, including lifecycle + hold reason rules."""
    values = {
        key: _normalize_descriptor_value(key, value)
        for key, value in raw.items()
        if key not in ("lifecycle_status", "hold_reason")
    }
    if "fixture_name" in values and values["fixture_name"]:
        if len(values["fixture_name"]) > 150:
            raise HTTPException(status_code=400, detail="Fixture name is too long (max 150 characters).")
    if "category" in values and values["category"] and len(values["category"]) > 40:
        raise HTTPException(status_code=400, detail="Category is too long (max 40 characters).")
    if "lifecycle_status" not in raw and "hold_reason" not in raw:
        return values
    try:
        current_status = getattr(fixture, "lifecycle_status", None) or LIFECYCLE_PRODUCTION
        status = (
            normalize_lifecycle_status(raw["lifecycle_status"])
            if "lifecycle_status" in raw
            else normalize_lifecycle_status(current_status)
        )
        values["lifecycle_status"] = status
        if status == LIFECYCLE_ON_HOLD:
            reason_raw = raw["hold_reason"] if "hold_reason" in raw else getattr(fixture, "hold_reason", None)
            values["hold_reason"] = normalize_hold_reason(reason_raw, required=True)
        else:
            values["hold_reason"] = None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    return values


@router.patch("/bulk-descriptors")
def bulk_update_fixture_descriptors(
    data: schemas.FixtureDescriptorsBulkUpdate,
    request: Request,
    db: Session = Depends(get_db),
):
    """Admin: patch only the descriptor fields sent per fixture (partial column updates)."""
    admin = require_admin(request)
    if not data.updates:
        return {"updated": 0}
    if len(data.updates) > 1000:
        raise HTTPException(status_code=400, detail="Too many fixtures in one request (max 1000)")

    ids = {item.fixture_id for item in data.updates}
    fixtures_by_id = {
        fx.fixture_id: fx
        for fx in db.query(models.Fixture).filter(models.Fixture.fixture_id.in_(ids)).all()
    }
    missing = sorted(ids - fixtures_by_id.keys())
    if missing:
        raise HTTPException(status_code=404, detail=f"Fixtures not found: {missing[:10]}")

    changed = {}
    fields_touched = set()
    for item in data.updates:
        fixture = fixtures_by_id[item.fixture_id]
        values = _prepare_descriptor_values(
            fixture, item.dict(exclude_unset=True, exclude={"fixture_id"})
        )
        if not values:
            continue
        changes = changed_fields(fixture, values)
        if changes:
            changed[fixture.fixture_name] = changes
            fields_touched.update(changes.keys())
        for key, value in values.items():
            setattr(fixture, key, value)

    if changed:
        # Keep audit payload small — full per-fixture diffs blow up on large bulk saves.
        sample_names = list(changed.keys())[:25]
        log_action(
            db,
            admin,
            "update",
            "fixture",
            None,
            f"Bulk edited fixture info on {len(changed)} fixture(s)",
            {
                "count": len(changed),
                "fields": sorted(fields_touched),
                "sample": sample_names,
            },
        )
    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        message = str(exc.orig if getattr(exc, "orig", None) else exc)
        if "manufacturer" in message or "production_line" in message:
            raise HTTPException(
                status_code=500,
                detail=(
                    "Fixtures table is missing manufacturer/production_line columns. "
                    "Restart mmis-backend so startup migrations can add them."
                ),
            ) from None
        raise HTTPException(status_code=500, detail=f"Could not save fixture info: {message}") from None
    return {"updated": len(data.updates)}


@router.patch("/{fixture_id}/descriptors", response_model=schemas.FixtureOut)
def update_fixture_descriptors(
    fixture_id: int,
    data: schemas.FixtureDescriptorsUpdate,
    request: Request,
    db: Session = Depends(get_db),
):
    """Admin quick edit of asset tag, serial, manufacturer and production line."""
    admin = require_admin(request)
    db_fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == fixture_id).first()
    if not db_fixture:
        raise HTTPException(status_code=404, detail="Fixture not found")

    values = _prepare_descriptor_values(db_fixture, data.dict(exclude_unset=True))
    changes = changed_fields(db_fixture, values)
    if changes:
        log_action(
            db, admin, "update", "fixture", fixture_id,
            f"Edited fixture {db_fixture.fixture_name}: {', '.join(changes)}", {"changes": changes},
        )
    for key, value in values.items():
        setattr(db_fixture, key, value)

    db.commit()
    db.refresh(db_fixture)
    return db_fixture


@router.get("/{fixture_id}", response_model=schemas.FixtureOut)
def get_single_fixture(fixture_id: int, db: Session = Depends(get_db)):
    """Get a single fixture by ID."""
    fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == fixture_id).first()
    if not fixture:
        raise HTTPException(status_code=404, detail="Fixture not found")
    return fixture


@router.put("/{fixture_id}", response_model=schemas.FixtureOut)
def update_fixture(fixture_id: int, fixture: schemas.FixtureBase, request: Request, db: Session = Depends(get_db)):
    """Update an existing fixture by ID (admin only)."""
    admin = require_admin(request)
    db_fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == fixture_id).first()
    if not db_fixture:
        raise HTTPException(status_code=404, detail="Fixture not found")

    # Only fields the client sent are updated, so older clients don't blank newer columns.
    # asset_tag / serial use "" not NULL — older DBs still have NOT NULL on those columns.
    update_data = fixture.dict(exclude_unset=True)
    descriptor_keys = ("manufacturer", "production_line", "asset_tag", "fixture_serial_number", "category")
    values = {}
    for key, value in update_data.items():
        if key in descriptor_keys:
            values[key] = _normalize_descriptor_value(key, value)
        elif key in ("lifecycle_status", "hold_reason"):
            continue
        else:
            values[key] = value if value is not None else ""
    if "lifecycle_status" in update_data or "hold_reason" in update_data:
        try:
            values.update(
                apply_lifecycle_fields(
                    {
                        "lifecycle_status": update_data.get(
                            "lifecycle_status", getattr(db_fixture, "lifecycle_status", None)
                        ),
                        "hold_reason": update_data.get("hold_reason", getattr(db_fixture, "hold_reason", None)),
                    }
                )
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from None

    # Guard against oversize values (DB columns are short VARCHAR).
    limits = {
        "fixture_name": 150,
        "test_area": 20,
        "project_name": 100,
        "category": 40,
        "asset_tag": 50,
        "fixture_serial_number": 100,
        "manufacturer": 100,
        "production_line": 50,
    }
    for key, limit in limits.items():
        if key in values and isinstance(values[key], str) and len(values[key]) > limit:
            raise HTTPException(
                status_code=400,
                detail=f"{key.replace('_', ' ').title()} is too long (max {limit} characters).",
            )

    changes = changed_fields(db_fixture, values)
    if changes:
        log_action(
            db, admin, "update", "fixture", fixture_id,
            f"Edited fixture {db_fixture.fixture_name}: {', '.join(changes)}", {"changes": changes},
        )
    for key, value in values.items():
        setattr(db_fixture, key, value)

    try:
        db.commit()
    except Exception as exc:
        db.rollback()
        message = str(exc.orig if getattr(exc, "orig", None) else exc)
        raise HTTPException(status_code=500, detail=f"Could not update fixture: {message}") from None
    db.refresh(db_fixture)
    return db_fixture


@router.post("/", response_model=schemas.FixtureOut)
def add_fixture(data: dict, request: Request, db: Session = Depends(get_db)):
    """Add a new fixture (admin only) and record it in Activity History."""
    admin = require_admin(request)
    employee_id = employee_id_from_token(admin)
    
    # Create FixtureBase from the data (excluding employee_id)
    # Convert None to empty string for optional fields
    fixture_data = {k: (v if v is not None else "") for k, v in data.items() if k != "employee_id"}
    for key in ("manufacturer", "production_line", "asset_tag", "fixture_serial_number", "category"):
        fixture_data[key] = _normalize_descriptor_value(key, fixture_data.get(key))
    try:
        status = normalize_lifecycle_status(fixture_data.get("lifecycle_status") or LIFECYCLE_PRODUCTION)
        fixture_data["lifecycle_status"] = status
        fixture_data["hold_reason"] = (
            normalize_hold_reason(fixture_data.get("hold_reason"), required=True)
            if status == LIFECYCLE_ON_HOLD
            else None
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    fx = schemas.FixtureBase(**fixture_data)
    
    # Create the fixture
    db_fixture = crud.create_fixture(db, fx)
    
    transaction = models.Transaction(
        item_id=None,  # Fixtures are not inventory items
        employee_id=employee_id,
        fixture_id=db_fixture.fixture_id,
        quantity_used=1,  # Representing that one fixture was added
        transaction_type="restock",  # Using "restock" for new fixtures added
        remarks="New fixture added",
        test_area=fx.test_area,
        project_name=fx.project_name,
    )
    db.add(transaction)
    log_action(
        db, admin, "create", "fixture", db_fixture.fixture_id,
        f"Added fixture {db_fixture.fixture_name} to {db_fixture.project_name} · {db_fixture.test_area}",
    )
    db.commit()
    db.refresh(db_fixture)
    
    return db_fixture


@router.delete("/{fixture_id}")
def delete_fixture(fixture_id: int, request: Request, db: Session = Depends(get_db)):
    """Permanently delete a fixture (Super Admin). Only fixtures with no PM or stock history can be deleted;
    pause PM for fixtures that are out of service instead."""
    admin = require_super_admin(request)
    fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == fixture_id).first()
    if not fixture:
        raise HTTPException(status_code=404, detail="Fixture not found")

    pm_records = db.query(models.FixturePMRecord).filter(models.FixturePMRecord.fixture_id == fixture_id).count()
    transactions = (
        db.query(models.Transaction)
        .filter(
            models.Transaction.fixture_id == fixture_id,
            or_(models.Transaction.remarks.is_(None), models.Transaction.remarks != "New fixture added"),
        )
        .count()
    )
    if pm_records or transactions:
        raise HTTPException(
            status_code=400,
            detail=(
                f"{fixture.fixture_name} has {pm_records} PM record(s) and {transactions} stock transaction(s), "
                "so it can't be deleted. Pause its PM instead if it is out of service."
            ),
        )

    # Only the "New fixture added" activity row is left; it would point at nothing.
    db.query(models.Transaction).filter(models.Transaction.fixture_id == fixture_id).delete(synchronize_session=False)
    log_action(
        db, admin, "delete", "fixture", fixture_id,
        f"Deleted fixture {fixture.fixture_name} ({fixture.project_name} · {fixture.test_area})",
    )
    db.delete(fixture)
    db.commit()
    return {"message": "Fixture deleted", "fixture_id": fixture_id}
