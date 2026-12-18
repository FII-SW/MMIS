from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File, Form
from sqlalchemy.orm import Session
from .. import crud, schemas, models
from ..database import get_db
from ..utils.audit import changed_fields, log_action
from ..utils.auth_deps import get_current_user, require_admin, require_editor, require_super_admin, employee_id_from_token
from ..utils.inventory_rules import project_requires_test_area
from ..utils.roles import is_super_admin
from ..utils.item_families import (
    build_family_index,
    canonical_family,
    clean_family,
    family_key,
    similar_groups,
)
from sqlalchemy import func
import os
import shutil
import uuid
from pathlib import Path
from typing import Optional


def _uploads_base_dir() -> Path:
    backend_dir = Path(__file__).resolve().parents[2]
    return backend_dir / "uploads"


def _item_images_dir() -> Path:
    return _uploads_base_dir() / "item_images"


def _safe_path_under(base: Path, relative_url: str) -> Optional[Path]:
    if not relative_url:
        return None
    rel = relative_url.lstrip("/")
    if rel.startswith("uploads/"):
        rel = rel[len("uploads/") :]
    candidate = (base / rel).resolve()
    try:
        candidate.relative_to(base.resolve())
    except ValueError:
        return None
    return candidate


router = APIRouter(prefix="/inventory", tags=["Inventory"])


_PLATFORM_SUFFIXES = ("Mobo", "Agora")


def shared_test_areas(test_area: str | None) -> list[str]:
    """FBT_Mobo also includes FBT_Agora (and the reverse). Same for BSI and ICT."""
    area = (test_area or "").strip()
    if not area:
        return []
    stem, sep, suffix = area.rpartition("_")
    if not sep:
        return [area]
    matched = next((name for name in _PLATFORM_SUFFIXES if name.lower() == suffix.lower()), None)
    if not matched:
        return [area]
    other = next(name for name in _PLATFORM_SUFFIXES if name.lower() != suffix.lower())
    return [f"{stem}_{suffix}", f"{stem}_{other}"]


@router.get("/", response_model=list[schemas.InventoryOut])
def get_inventory(
    project: str | None = None,
    test_area: str | None = None,
    test_areas: str | None = None,
    include_shared: bool = False,
    family: str | None = None,
    db: Session = Depends(get_db)
):
    query = db.query(models.Inventory)

    if project:
        query = query.filter(models.Inventory.project_name == project)

    areas = [part.strip() for part in (test_areas or "").split(",") if part.strip()]
    if not areas and test_area:
        areas = shared_test_areas(test_area) if include_shared else [test_area.strip()]
    if len(areas) == 1:
        query = query.filter(models.Inventory.test_area == areas[0])
    elif len(areas) > 1:
        query = query.filter(models.Inventory.test_area.in_(areas))

    if family:
        query = query.filter(models.Inventory.item_family == family.strip())

    return query.order_by(models.Inventory.item_family.nulls_last(), models.Inventory.item_name).all()


@router.get("/families")
def list_item_families(
    project: str | None = None,
    db: Session = Depends(get_db),
):
    """Distinct item families for pickers (all projects, optional project filter)."""
    query = db.query(models.Inventory.item_family).filter(
        models.Inventory.item_family.isnot(None),
        models.Inventory.item_family != "",
    )
    if project:
        query = query.filter(models.Inventory.project_name == project)
    names = sorted({(row[0] or "").strip() for row in query.distinct().all() if (row[0] or "").strip()})
    return {"families": names}


def _family_counts(db: Session) -> list[tuple[str, int]]:
    rows = (
        db.query(models.Inventory.item_family, func.count(models.Inventory.item_id))
        .filter(models.Inventory.item_family.isnot(None), models.Inventory.item_family != "")
        .group_by(models.Inventory.item_family)
        .all()
    )
    return [(name, int(count)) for name, count in rows if (name or "").strip()]


def _family_index(db: Session) -> dict[str, str]:
    return build_family_index(_family_counts(db))


@router.get("/families/summary")
def family_summary(request: Request, db: Session = Depends(get_db)):
    """Admin: every family with its item count and projects, plus groups that look like duplicates."""
    require_admin(request)
    rows = (
        db.query(models.Inventory.item_family, models.Inventory.project_name, models.Inventory.item_part_number)
        .filter(models.Inventory.item_family.isnot(None), models.Inventory.item_family != "")
        .all()
    )
    families: dict[str, dict] = {}
    for name, project, part in rows:
        entry = families.setdefault(name, {"name": name, "item_count": 0, "projects": set(), "part_numbers": set()})
        entry["item_count"] += 1
        if project:
            entry["projects"].add(project)
        if part:
            entry["part_numbers"].add(part)
    out = [
        {
            "name": e["name"],
            "item_count": e["item_count"],
            "projects": sorted(e["projects"]),
            "part_numbers": sorted(e["part_numbers"])[:8],
        }
        for e in sorted(families.values(), key=lambda e: e["name"].lower())
    ]
    unassigned = (
        db.query(func.count(models.Inventory.item_id))
        .filter((models.Inventory.item_family.is_(None)) | (models.Inventory.item_family == ""))
        .scalar()
    )
    return {
        "families": out,
        "duplicate_groups": similar_groups([(f["name"], f["item_count"]) for f in out]),
        "unassigned_items": int(unassigned or 0),
    }


@router.post("/families/rename")
def rename_family(data: dict, request: Request, db: Session = Depends(get_db)):
    """Admin: rename a family, or merge it into another by giving that family's name.
    Case-insensitive: renaming 'black fan' also moves 'Black Fan' items."""
    admin = require_admin(request)
    source = clean_family(data.get("from"))
    target = clean_family(data.get("to"))
    if not source:
        raise HTTPException(status_code=400, detail="Choose the family to rename")
    if not target:
        raise HTTPException(status_code=400, detail="Enter the new family name")
    index = _family_index(db)
    target = index.get(family_key(target), target)  # merging into an existing family keeps its spelling

    moved = 0
    for item in db.query(models.Inventory).filter(models.Inventory.item_family.isnot(None)).all():
        if family_key(item.item_family) == family_key(source) and item.item_family != target:
            item.item_family = target
            moved += 1
    if moved == 0:
        raise HTTPException(status_code=404, detail=f"No items are in the family '{source}'")
    log_action(
        db, admin, "update", "item_family", None,
        f"Renamed family '{source}' → '{target}' ({moved} item(s))",
        {"from": source, "to": target, "items": moved},
    )
    db.commit()
    return {"from": source, "to": target, "items_updated": moved}


@router.post("/bulk-sync")
async def bulk_sync_inventory(
    request: Request,
    file: UploadFile = File(...),
    dry_run: bool = Form(False),
    db: Session = Depends(get_db),
):
    """
    Admin: upload CSV to sync inventory for any project(s).
    Match by Item ID (preferred) or project + test area + part number.
    Updates quantity; optionally name, family, min count, manufacturer when columns present.
    With dry_run=true nothing is saved: the same checks run and the result lists what WOULD change,
    so the admin can review it before confirming.
    """
    import csv
    import io

    admin = require_admin(request)
    raw = await file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file")

    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV has no header row")

    def norm_key(k: str) -> str:
        return (k or "").strip().lower().replace("_", " ")

    field_map = {norm_key(k): k for k in reader.fieldnames}

    def cell(row: dict, *aliases: str) -> str | None:
        for alias in aliases:
            key = field_map.get(norm_key(alias))
            if key is not None and row.get(key) is not None and str(row.get(key)).strip() != "":
                return str(row.get(key)).strip()
        return None

    updated = 0
    created = 0
    skipped = 0
    errors: list[dict] = []
    preview: list[dict] = []
    family_index = _family_index(db)

    for index, row in enumerate(reader, start=2):
        item_id_raw = cell(row, "item id", "item_id", "id")
        project = cell(row, "project name", "project_name", "project")
        test_area = cell(row, "test area", "test_area")
        part = cell(row, "part number", "item_part_number", "part_number", "pn")
        qty_raw = cell(row, "current quantity", "item_current_quantity", "quantity", "qty")
        name = cell(row, "item name", "item_name", "name")
        family = cell(row, "family", "item_family", "item family")
        if family is not None:
            family = canonical_family(family_index, family)
            if family:
                family_index.setdefault(family_key(family), family)
        min_raw = cell(row, "minimum count", "item_min_count", "min count", "min")
        manufacturer = cell(row, "manufacturer", "item_manufacturer")

        db_item = None
        if item_id_raw:
            try:
                item_id = int(float(item_id_raw))
            except (TypeError, ValueError):
                errors.append({"row": index, "error": f"Invalid Item ID: {item_id_raw}"})
                skipped += 1
                continue
            db_item = db.query(models.Inventory).filter(models.Inventory.item_id == item_id).first()
            if not db_item:
                errors.append({"row": index, "error": f"Item ID {item_id} not found"})
                skipped += 1
                continue
        elif project and part:
            q = db.query(models.Inventory).filter(
                models.Inventory.project_name == project,
                models.Inventory.item_part_number == part,
            )
            if test_area:
                q = q.filter(models.Inventory.test_area == test_area)
            matches = q.all()
            if len(matches) > 1:
                errors.append(
                    {
                        "row": index,
                        "error": f"Multiple items match {project} / {test_area or '—'} / {part}; use Item ID",
                    }
                )
                skipped += 1
                continue
            if len(matches) == 1:
                db_item = matches[0]
        else:
            errors.append({"row": index, "error": "Need Item ID, or Project Name + Part Number"})
            skipped += 1
            continue

        if db_item is None:
            # Create only when name + project + part + qty provided
            if not (name and project and part and qty_raw is not None):
                errors.append(
                    {
                        "row": index,
                        "error": "No matching item; to create provide Item Name, Project, Part Number, Quantity",
                    }
                )
                skipped += 1
                continue
            if project_requires_test_area(project) and not test_area:
                errors.append({"row": index, "error": "Test area required for this project"})
                skipped += 1
                continue
            try:
                qty = int(float(qty_raw))
            except (TypeError, ValueError):
                errors.append({"row": index, "error": f"Invalid quantity: {qty_raw}"})
                skipped += 1
                continue
            if qty < 0:
                errors.append({"row": index, "error": "Quantity must be ≥ 0"})
                skipped += 1
                continue
            min_count = 0
            if min_raw is not None:
                try:
                    min_count = int(float(min_raw))
                except (TypeError, ValueError):
                    errors.append({"row": index, "error": f"Invalid min count: {min_raw}"})
                    skipped += 1
                    continue
            db_item = models.Inventory(
                item_name=name,
                item_part_number=part,
                item_current_quantity=qty,
                item_min_count=max(0, min_count),
                item_manufacturer=manufacturer,
                item_family=family,
                test_area=test_area,
                project_name=project,
                item_type="part",
            )
            db.add(db_item)
            db.flush()
            log_action(
                db,
                admin,
                "create",
                "item",
                db_item.item_id,
                f"Bulk sync created {name} ({part}) in {project}"
                + (f" · {test_area}" if test_area else ""),
            )
            created += 1
            preview.append(
                {
                    "row": index,
                    "action": "create",
                    "item_name": name,
                    "part_number": part,
                    "project": project,
                    "test_area": test_area,
                    "changes": [f"new item, qty {qty}"] + ([f"family {family}"] if family else []),
                }
            )
            continue

        changes = []
        if qty_raw is not None:
            try:
                qty = int(float(qty_raw))
            except (TypeError, ValueError):
                errors.append({"row": index, "error": f"Invalid quantity: {qty_raw}"})
                skipped += 1
                continue
            if qty < 0:
                errors.append({"row": index, "error": "Quantity must be ≥ 0"})
                skipped += 1
                continue
            if int(db_item.item_current_quantity or 0) != qty:
                changes.append(f"qty {int(db_item.item_current_quantity or 0)}→{qty}")
                db_item.item_current_quantity = qty
        if name and name != (db_item.item_name or ""):
            changes.append(f"name {db_item.item_name or chr(8212)}→{name}")
            db_item.item_name = name
        if family is not None and family != (db_item.item_family or ""):
            changes.append(f"family {db_item.item_family or chr(8212)}→{family or chr(8212)}")
            db_item.item_family = family or None
        if min_raw is not None:
            try:
                min_count = int(float(min_raw))
            except (TypeError, ValueError):
                errors.append({"row": index, "error": f"Invalid min count: {min_raw}"})
                skipped += 1
                continue
            if int(db_item.item_min_count or 0) != min_count:
                changes.append(f"min {int(db_item.item_min_count or 0)}→{max(0, min_count)}")
                db_item.item_min_count = max(0, min_count)
        if manufacturer is not None and manufacturer != (db_item.item_manufacturer or ""):
            changes.append("manufacturer")
            db_item.item_manufacturer = manufacturer or None

        if changes:
            log_action(
                db,
                admin,
                "update",
                "item",
                db_item.item_id,
                f"Bulk sync {db_item.item_name}: {', '.join(changes)}",
            )
            updated += 1
            preview.append(
                {
                    "row": index,
                    "action": "update",
                    "item_id": db_item.item_id,
                    "item_name": db_item.item_name,
                    "part_number": db_item.item_part_number,
                    "project": db_item.project_name,
                    "test_area": db_item.test_area,
                    "changes": changes,
                }
            )
        else:
            skipped += 1

    if dry_run:
        db.rollback()  # nothing from this file is saved, including audit entries
    else:
        db.commit()
    verb = "would be" if dry_run else "were"
    return {
        "dry_run": dry_run,
        "updated": updated,
        "created": created,
        "skipped": skipped,
        "errors": errors[:50],
        "error_count": len(errors),
        "preview": preview[:200],
        "preview_truncated": len(preview) > 200,
        "message": (
            f"{updated} items {verb} updated, {created} {verb} created, {skipped} unchanged/skipped"
            if dry_run
            else f"Sync complete: {updated} updated, {created} created, {skipped} unchanged/skipped"
        )
        + (f", {len(errors)} row errors" if errors else ""),
    }


@router.get("/{item_id}", response_model=schemas.InventoryOut)
def get_single_item(item_id: int, db: Session = Depends(get_db)):
    item = db.query(models.Inventory).filter(models.Inventory.item_id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    return item


@router.post("/")
def add_inventory(data: dict, request: Request, db: Session = Depends(get_db)):
    """Add new inventory item (admin only). Always inserts a new row for every project."""
    admin = require_admin(request)
    employee_id = employee_id_from_token(admin)
    def _require_text(field: str, label: str):
        value = data.get(field)
        if value is None or not str(value).strip():
            raise HTTPException(status_code=400, detail=f"{label} is required")

    _require_text("item_name", "Item name")
    _require_text("project_name", "Project name")
    _require_text("item_part_number", "Part number")

    project_name = str(data.get("project_name", "")).strip()
    test_area_raw = data.get("test_area")
    test_area = str(test_area_raw).strip() if test_area_raw is not None else ""

    if project_requires_test_area(project_name) and not test_area:
        raise HTTPException(status_code=400, detail="Test area is required for this project")

    data["test_area"] = test_area or None

    # Normalize fields before insert (same rules for every project and test area)
    for field in ("item_name", "project_name", "item_part_number", "item_description", "item_family"):
        raw = data.get(field)
        if raw is not None:
            data[field] = str(raw).strip() or None
    if data.get("item_name") is None:
        raise HTTPException(status_code=400, detail="Item name is required")

    if data.get("item_family"):
        data["item_family"] = canonical_family(_family_index(db), data["item_family"])

    data.pop("confirm_merge", None)
    user_remarks = str(data.pop("remarks", None) or "").strip()[:500]

    if data.get("item_current_quantity") is None:
        raise HTTPException(status_code=400, detail="Current quantity is required")
    try:
        qty = int(data.get("item_current_quantity"))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Current quantity must be a valid number")
    if qty < 0:
        raise HTTPException(status_code=400, detail="Current quantity must be 0 or greater")

    # Extract employee_id from JWT (ignore client-supplied value)
    data.pop("employee_id", None)
    
    # Create InventoryBase from the data
    item_data = {k: v for k, v in data.items() if k != "employee_id"}
    item = schemas.InventoryBase(**item_data)

    # Get first available fixture before creating inventory (needed for transaction)
    default_fixture = None
    if employee_id:
        default_fixture = db.query(models.Fixture).first()
        if not default_fixture:
            raise HTTPException(status_code=400, detail="No fixtures available. Please create at least one fixture.")

    db_item = crud.insert_new_inventory_item(db, item)

    # Create transaction record if employee_id is provided (for activity history)
    if employee_id and default_fixture:
        transaction = models.Transaction(
            item_id=db_item.item_id,
            employee_id=employee_id,
            fixture_id=default_fixture.fixture_id,
            quantity_used=item.item_current_quantity,
            transaction_type="restock",
            remarks=f"New item added · {user_remarks}" if user_remarks else "New item added",
            test_area=item.test_area,
            project_name=item.project_name,
        )
        db.add(transaction)
        log_action(
            db, admin, "create", "item", db_item.item_id,
            f"Added new item {db_item.item_name} ({db_item.item_part_number}) to {db_item.project_name}"
            + (f" · {db_item.test_area}" if db_item.test_area else "")
            + f" with quantity {db_item.item_current_quantity}",
        )
        db.commit()
        db.refresh(db_item)

    return {
        "item_id": db_item.item_id,
        "item_name": db_item.item_name,
        "item_description": db_item.item_description,
        "item_part_number": db_item.item_part_number,
        "item_current_quantity": db_item.item_current_quantity,
        "item_min_count": db_item.item_min_count,
        "item_unit": db_item.item_unit,
        "item_unit_price": db_item.item_unit_price,
        "item_manufacturer": db_item.item_manufacturer,
        "item_type": db_item.item_type,
        "item_family": db_item.item_family,
        "test_area": db_item.test_area,
        "project_name": db_item.project_name,
        "item_life_cycle": db_item.item_life_cycle,
        "item_image_url": db_item.item_image_url,
        "created_at": db_item.created_at,
        "is_new_item": True,
        "message": "New item created",
    }


@router.put("/{item_id}")
def update_inventory(item_id: int, item: schemas.InventoryBase, request: Request, db: Session = Depends(get_db)):
    """Update an existing inventory item by ID (admin only).
    Super Admin may also set on-hand quantity; other admins still use Restock to add stock."""
    admin = require_admin(request)
    db_item = db.query(models.Inventory).filter(models.Inventory.item_id == item_id).first()
    if not db_item:
        raise HTTPException(status_code=404, detail="Item not found")
    
    # Update all fields except quantity / image (image via upload endpoints; quantity below)
    update_data = item.dict(exclude={"item_current_quantity", "item_image_url"})
    if update_data.get("item_family") is not None:
        # same family typed in another case reuses the spelling already in use; blank clears it
        update_data["item_family"] = canonical_family(_family_index(db), update_data["item_family"]) or ""
    changes = changed_fields(db_item, {k: v for k, v in update_data.items() if v is not None})
    if changes:
        log_action(
            db, admin, "update", "item", item_id,
            f"Edited item {db_item.item_name} ({db_item.project_name}): {', '.join(changes)}",
            {"changes": changes},
        )
    for key, value in update_data.items():
        if value is not None:
            setattr(db_item, key, value)

    if is_super_admin(admin.get("role")) and item.item_current_quantity is not None:
        try:
            new_qty = int(item.item_current_quantity)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Current quantity must be a valid number")
        if new_qty < 0:
            raise HTTPException(status_code=400, detail="Current quantity must be 0 or greater")
        old_qty = int(db_item.item_current_quantity or 0)
        if new_qty != old_qty:
            db_item.item_current_quantity = new_qty
            log_action(
                db,
                admin,
                "quantity.set",
                "item",
                item_id,
                f"Set quantity for {db_item.item_name} ({db_item.project_name}): {old_qty} → {new_qty}",
                {"old_quantity": old_qty, "new_quantity": new_qty},
            )
    
    db.commit()
    db.refresh(db_item)
    return db_item



@router.delete("/{item_id}")
def delete_inventory_item(item_id: int, request: Request, db: Session = Depends(get_db)):
    """Permanently delete an item (Super Admin). Only items with no history can be deleted,
    so reports and Activity History never lose their item."""
    admin = require_super_admin(request)
    item = db.query(models.Inventory).filter(models.Inventory.item_id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")

    history = (
        db.query(models.Transaction).filter(models.Transaction.item_id == item_id).count()
        + db.query(models.Report).filter(models.Report.item_id == item_id).count()
    )
    if history:
        raise HTTPException(
            status_code=400,
            detail=(
                f"{item.item_name} has {history} history record(s) (requests, restocks, reports), so it can't be "
                "deleted. Set its quantity and minimum count to 0 instead."
            ),
        )

    image_path = _safe_path_under(_uploads_base_dir(), item.item_image_url) if item.item_image_url else None
    log_action(
        db, admin, "delete", "item", item_id,
        f"Deleted item {item.item_name} ({item.item_part_number}) from {item.project_name}",
    )
    db.delete(item)
    db.commit()
    if image_path and image_path.exists() and image_path.is_file():
        try:
            image_path.unlink()
        except OSError:
            pass
    return {"message": "Item deleted", "item_id": item_id}


@router.post("/request")
def request_item(data: schemas.RequestCreate, request: Request, db: Session = Depends(get_db)):
    user = require_editor(request)
    employee_id = employee_id_from_token(user)

    item_id = data.item_id
    qty = data.quantity
    user_remarks = (data.remarks or "").strip() or None

    if qty <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be greater than 0")

    # Lock the row to prevent race conditions
    item = (
        db.query(models.Inventory)
        .filter(models.Inventory.item_id == item_id)
        .with_for_update()
        .first()
    )

    if not item:
        raise HTTPException(status_code=404, detail="Item not found")

    # Check if current project has enough stock
    if item.item_current_quantity >= qty:
        # Normal request - enough stock in current project
        item.item_current_quantity -= qty
        
        transaction = models.Transaction(
            item_id=item_id,
            employee_id=employee_id,
            fixture_id=data.fixture_id,
            quantity_used=qty,
            test_area=item.test_area,
            project_name=item.project_name,
            transaction_type="request",
            remarks=user_remarks,
        )
        
        db.add(transaction)
        db.commit()
        
        return {
            "message": "Request successful", 
            "new_quantity": item.item_current_quantity,
            "transfer_used": False
        }
    
    # Not enough stock in current project - check other projects for same catalog item
    other_project_candidates = (
        db.query(models.Inventory)
        .filter(
            models.Inventory.item_id != item_id,
            models.Inventory.item_current_quantity > 0,
        )
        .order_by(models.Inventory.item_current_quantity.desc())
        .all()
    )
    available_in_other_projects = [
        c for c in other_project_candidates if crud.is_same_catalog_item(item, c)
    ]
    
    if not available_in_other_projects:
        raise HTTPException(
            status_code=400, 
            detail=f"Not enough stock. Available: {item.item_current_quantity}, Requested: {qty}. No stock available in other projects."
        )
    
    # Calculate how much we need from other projects
    remaining_needed = qty - item.item_current_quantity
    used_from_current = item.item_current_quantity
    
    # Transfer from other projects first
    transfers_made = []
    total_transferred = 0
    
    for source_item in available_in_other_projects:
        if total_transferred >= remaining_needed:
            break
            
        # Lock the source item
        source_item_locked = (
            db.query(models.Inventory)
            .filter(models.Inventory.item_id == source_item.item_id)
            .with_for_update()
            .first()
        )
        
        if not source_item_locked or source_item_locked.item_current_quantity == 0:
            continue
        
        transfer_qty = min(
            source_item_locked.item_current_quantity,
            remaining_needed - total_transferred
        )
        
        # Deduct from source project
        source_item_locked.item_current_quantity -= transfer_qty
        
        # Add to destination project
        item.item_current_quantity += transfer_qty
        
        # Create transfer transaction for source project
        transfer_tx_source = models.Transaction(
            item_id=source_item_locked.item_id,
            employee_id=employee_id,
            fixture_id=data.fixture_id,
            quantity_used=transfer_qty,
            test_area=source_item_locked.test_area,
            project_name=source_item_locked.project_name,
            transaction_type="transfer_out",
            remarks=f"Transferred to {item.project_name} project. Request ID: {item_id}"
        )
        db.add(transfer_tx_source)
        
        # Create transfer transaction for destination project
        transfer_tx_dest = models.Transaction(
            item_id=item_id,
            employee_id=employee_id,
            fixture_id=data.fixture_id,
            quantity_used=transfer_qty,
            test_area=item.test_area,
            project_name=item.project_name,
            transaction_type="transfer_in",
            remarks=f"Transferred from {source_item_locked.project_name} project. Source Item ID: {source_item_locked.item_id}"
        )
        db.add(transfer_tx_dest)
        
        transfers_made.append({
            "from_project": source_item_locked.project_name,
            "from_item_id": source_item_locked.item_id,
            "quantity": transfer_qty
        })
        
        total_transferred += transfer_qty
    
    # Now deduct the full requested quantity from destination
    # (which now has original stock + transferred items)
    item.item_current_quantity -= qty
    
    # Create final request transaction for the full quantity
    transfer_note = (
        f"Fulfilled via cross-project transfer. Used {used_from_current} from current project, "
        f"{total_transferred} transferred from other projects."
    )
    final_request_tx = models.Transaction(
        item_id=item_id,
        employee_id=employee_id,
        fixture_id=data.fixture_id,
        quantity_used=qty,
        test_area=item.test_area,
        project_name=item.project_name,
        transaction_type="request",
        remarks=f"{user_remarks} | {transfer_note}" if user_remarks else transfer_note,
    )
    db.add(final_request_tx)
    
    db.commit()
    db.refresh(item)
    
    return {
        "message": "Request fulfilled with cross-project transfer",
        "new_quantity": item.item_current_quantity,
        "transfer_used": True,
        "used_from_current": used_from_current,
        "transferred_from_other_projects": total_transferred,
        "transfers": transfers_made
    }


@router.post("/restock")
def restock_item(data: dict, request: Request, db: Session = Depends(get_db)):
    """Restock an item by adding quantity (admin only)."""
    admin = require_admin(request)
    employee_id = employee_id_from_token(admin)

    item_id = data.get("item_id")
    quantity = data.get("quantity")
    remarks = data.get("remarks", "")

    if not item_id or quantity is None:
        raise HTTPException(status_code=400, detail="item_id and quantity are required")

    if quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be greater than 0")

    # Lock the row to prevent race conditions
    item = (
        db.query(models.Inventory)
        .filter(models.Inventory.item_id == item_id)
        .with_for_update()
        .first()
    )

    if not item:
        raise HTTPException(status_code=404, detail="Item not found")

    # Add quantity
    item.item_current_quantity += quantity
    
    # Create transaction record for restock
    # Use first available fixture as default for restock (restock doesn't require a specific fixture)
    default_fixture = db.query(models.Fixture).first()
    if not default_fixture:
        # If no fixtures exist, create a dummy transaction without fixture
        # But since fixture_id is required, we'll need at least one fixture
        # For now, raise an error or use a workaround
        raise HTTPException(status_code=400, detail="No fixtures available. Please create at least one fixture.")
    
    fixture_id = default_fixture.fixture_id
    
    transaction = models.Transaction(
        item_id=item_id,
        employee_id=employee_id,
        fixture_id=fixture_id,
        quantity_used=quantity,
        transaction_type="restock",
        remarks=remarks,
        test_area=item.test_area,
        project_name=item.project_name,
    )
    
    db.add(transaction)
    log_action(
        db, admin, "restock", "item", item_id,
        f"Restocked {quantity} × {item.item_name} ({item.project_name}); now {item.item_current_quantity}",
        {"quantity": quantity, "new_quantity": item.item_current_quantity, "remarks": remarks or None},
    )
    db.commit()
    db.refresh(item)

    return {"message": "Restock successful", "new_quantity": item.item_current_quantity}


@router.post("/upload-image")
async def upload_item_image(
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload an image file and return the URL path (admin only)."""
    require_admin(request)
    upload_dir = _item_images_dir()
    upload_dir.mkdir(parents=True, exist_ok=True)

    # Validate file type
    allowed_extensions = {".jpg", ".jpeg", ".png", ".gif", ".webp"}
    file_extension = Path(file.filename or "").suffix.lower()

    if file_extension not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type. Allowed types: {', '.join(allowed_extensions)}",
        )

    safe_filename = f"{uuid.uuid4().hex}{file_extension}"
    file_path = upload_dir / safe_filename
    
    # Save file
    try:
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save file: {str(e)}")
    
    # Return the URL path
    image_url = f"/uploads/item_images/{safe_filename}"
    return {"image_url": image_url, "filename": safe_filename}


@router.post("/upload-image/{item_id}")
async def upload_and_update_item_image(
    item_id: int,
    request: Request,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload an image for a specific inventory item and update the database (admin only)."""
    admin = require_admin(request)
    # Verify item exists
    item = db.query(models.Inventory).filter(models.Inventory.item_id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    
    # Get the backend directory
    upload_dir = _item_images_dir()
    upload_dir.mkdir(parents=True, exist_ok=True)

    # Validate file type
    allowed_extensions = {".jpg", ".jpeg", ".png", ".gif", ".webp"}
    file_extension = Path(file.filename or "").suffix.lower()

    if file_extension not in allowed_extensions:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid file type. Allowed types: {', '.join(allowed_extensions)}",
        )

    # Generate filename using item_id to ensure uniqueness
    safe_filename = f"item_{item_id}{file_extension}"
    file_path = upload_dir / safe_filename

    # Delete old image if it exists (only under uploads/)
    if item.item_image_url:
        old_image_path = _safe_path_under(_uploads_base_dir(), item.item_image_url)
        if old_image_path and old_image_path.exists() and old_image_path.is_file():
            try:
                old_image_path.unlink()
            except Exception:
                pass
    
    # Save new file
    try:
        with open(file_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to save file: {str(e)}")
    
    # Update item with image URL
    item.item_image_url = f"/uploads/item_images/{safe_filename}"
    log_action(db, admin, "update", "item", item_id, f"Changed the photo of {item.item_name} ({item.project_name})")
    db.commit()
    db.refresh(item)
    
    return {"message": "Image uploaded successfully", "image_url": item.item_image_url}


# New endpoint to get available items from other projects
@router.get("/{item_id}/alternatives")
def get_alternative_items(item_id: int, db: Session = Depends(get_db)):
    """Get the same item from other projects that have stock available."""
    item = db.query(models.Inventory).filter(models.Inventory.item_id == item_id).first()
    
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    
    # Find same catalog items in other projects
    candidates = (
        db.query(models.Inventory)
        .filter(
            models.Inventory.item_id != item_id,
            models.Inventory.item_current_quantity > 0,
        )
        .order_by(models.Inventory.item_current_quantity.desc())
        .all()
    )
    alternatives = [c for c in candidates if crud.is_same_catalog_item(item, c)]

    return alternatives


# New endpoint for explicit transfer between projects
@router.post("/transfer")
def transfer_item(data: dict, request: Request, db: Session = Depends(get_db)):
    """Explicitly transfer items from one project/test area row to another (admin only).

    Source and destination must already exist as inventory rows for the same catalog
    item (same name, part number, and description). Fixture is optional — this is a
    stock move between locations, not a request against a fixture.
    """
    admin = require_admin(request)
    employee_id = employee_id_from_token(admin)

    source_item_id = data.get("source_item_id")
    dest_item_id = data.get("dest_item_id")
    quantity = data.get("quantity")
    fixture_id = data.get("fixture_id") or None
    remarks = (data.get("remarks") or "").strip()

    if not source_item_id or not dest_item_id or quantity is None or quantity == "":
        raise HTTPException(status_code=400, detail="Source item, destination item, and quantity are required")

    try:
        quantity = int(quantity)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Quantity must be a whole number")

    if quantity <= 0:
        raise HTTPException(status_code=400, detail="Quantity must be greater than 0")

    if str(source_item_id) == str(dest_item_id):
        raise HTTPException(status_code=400, detail="Source and destination must be different inventory rows")

    if fixture_id not in (None, ""):
        try:
            fixture_id = int(fixture_id)
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Fixture is invalid")
        fixture = db.query(models.Fixture).filter(models.Fixture.fixture_id == fixture_id).first()
        if not fixture:
            raise HTTPException(status_code=404, detail="Fixture not found")
    else:
        fixture_id = None

    source_item = (
        db.query(models.Inventory)
        .filter(models.Inventory.item_id == source_item_id)
        .with_for_update()
        .first()
    )
    dest_item = (
        db.query(models.Inventory)
        .filter(models.Inventory.item_id == dest_item_id)
        .with_for_update()
        .first()
    )

    if not source_item or not dest_item:
        raise HTTPException(status_code=404, detail="Source or destination item not found")

    if not crud.is_same_catalog_item(source_item, dest_item):
        raise HTTPException(
            status_code=400,
            detail="Items must have the same name, part number, and description",
        )

    if source_item.item_current_quantity < quantity:
        raise HTTPException(
            status_code=400,
            detail=f"Insufficient stock. Available: {source_item.item_current_quantity}, Requested: {quantity}",
        )

    source_item.item_current_quantity -= quantity
    dest_item.item_current_quantity += quantity

    dest_label = f"{dest_item.project_name}" + (f" · {dest_item.test_area}" if dest_item.test_area else "")
    source_label = f"{source_item.project_name}" + (f" · {source_item.test_area}" if source_item.test_area else "")
    out_remarks = f"Transferred to {dest_label}."
    in_remarks = f"Transferred from {source_label}."
    if remarks:
        out_remarks = f"{out_remarks} {remarks}"
        in_remarks = f"{in_remarks} {remarks}"

    transfer_out_tx = models.Transaction(
        item_id=source_item_id,
        employee_id=employee_id,
        fixture_id=fixture_id,
        quantity_used=quantity,
        test_area=source_item.test_area,
        project_name=source_item.project_name,
        transaction_type="transfer_out",
        remarks=out_remarks,
    )
    transfer_in_tx = models.Transaction(
        item_id=dest_item_id,
        employee_id=employee_id,
        fixture_id=fixture_id,
        quantity_used=quantity,
        test_area=dest_item.test_area,
        project_name=dest_item.project_name,
        transaction_type="transfer_in",
        remarks=in_remarks,
    )

    db.add(transfer_out_tx)
    db.add(transfer_in_tx)
    log_action(
        db, admin, "transfer", "item", source_item_id,
        f"Transferred {quantity} × {source_item.item_name} from {source_label} to {dest_label}",
        {
            "quantity": quantity,
            "dest_item_id": dest_item_id,
            "fixture_id": fixture_id,
            "remarks": remarks or None,
        },
    )
    db.commit()
    db.refresh(source_item)
    db.refresh(dest_item)

    return {
        "message": "Transfer successful",
        "source_quantity": source_item.item_current_quantity,
        "dest_quantity": dest_item.item_current_quantity,
        "quantity": quantity,
        "source_item_id": source_item.item_id,
        "dest_item_id": dest_item.item_id,
    }
    
