# backend/app/routes/calibration.py
"""Calibration tracking: Keysight systems first, any asset supported.

* Result passed / failed, performed by vendor or internal, 6-month cycle (per asset, default 6).
* Internal calibrations get a generated PDF certificate (the system txt files are kept too).
* calibration_date can be changed after the fact (vendor paperwork often arrives days later).
* IndySoft history can be imported in bulk (CSV + attached files); nothing is overwritten.
"""
import calendar
import csv
import io
import os
import re
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Employee
from ..models_calibration import CalibrationAsset, CalibrationFile, CalibrationRecord
from ..utils.audit import log_action
from ..utils.auth_deps import employee_id_from_token, get_current_user, require_admin, require_editor

router = APIRouter(prefix="/calibration", tags=["Calibration"])

DUE_SOON_DAYS = 30
RESULTS = ("passed", "failed")
PERFORMERS = ("internal", "vendor")
MAX_FILE_BYTES = 25 * 1024 * 1024
ALLOWED_EXT = {".txt", ".pdf", ".png", ".jpg", ".jpeg", ".csv", ".xlsx", ".xls", ".doc", ".docx", ".zip"}


# ---------------------------------------------------------------- helpers
def _upload_dir() -> Path:
    path = Path(__file__).resolve().parents[2] / "uploads" / "calibration"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _add_months(d: date, months: int) -> date:
    month_index = d.month - 1 + months
    year = d.year + month_index // 12
    month = month_index % 12 + 1
    return date(year, month, min(d.day, calendar.monthrange(year, month)[1]))


def _due_date(cal_date: date, months: int) -> date:
    """IndySoft convention (seen on your labels and certificates): due on the LAST DAY of the month
    that is `months` after the calibration, e.g. 8/5/2026 -> 2/28/2027."""
    target = _add_months(cal_date, months)
    return date(target.year, target.month, calendar.monthrange(target.year, target.month)[1])


def _default_due(cal_date: date, months: int, performed_by: str, source: str = "mmis") -> date:
    """Due date when nobody typed one in.
    - internal calibrations and IndySoft history: end of month (IndySoft convention)
    - vendor calibrations done in MMIS: the exact same day `months` later (what vendor certificates state,
      e.g. 2025-12-02 -> 2026-06-02). A date printed on the certificate always wins over this."""
    if performed_by == "vendor" and source != "indysoft":
        return _add_months(cal_date, months)
    return _due_date(cal_date, months)


def _norm_name(value) -> str:
    """'KEYSIGHT 3070 28' == 'Keysight_3070_28' == 'keysight-3070-28'."""
    return re.sub(r"[^a-z0-9]", "", str(value or "").lower())


def _find_asset_by_name(db: Session, name: str):
    """Exact match first, then by normalised name (IndySoft 'KEYSIGHT 3070 28' vs MMIS 'Keysight_3070_28')."""
    asset = db.query(CalibrationAsset).filter(CalibrationAsset.asset_name == name).first()
    if asset:
        return asset
    key = _norm_name(name)
    if not key:
        return None
    for candidate in db.query(CalibrationAsset).all():
        if _norm_name(candidate.asset_name) == key or _norm_name(candidate.indysoft_id) == key:
            return candidate
    return None


def _parse_date(value) -> date | None:
    if value is None or str(value).strip() == "":
        return None
    text = str(value).strip().split(" ")[0] if re.match(r"^\d{4}-\d{2}-\d{2}", str(value).strip()) else str(value).strip()
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%m/%d/%y", "%d-%b-%Y", "%d-%b-%y", "%Y/%m/%d", "%b %d, %Y", "%m-%d-%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    raise HTTPException(status_code=400, detail=f"Unrecognised date: {value}")


def _norm_result(value) -> str:
    text = str(value or "").strip().lower()
    if text in ("pass", "passed", "p", "ok", "in tolerance", "in-tolerance", "true", "yes"):
        return "passed"
    if text in ("fail", "failed", "f", "out of tolerance", "out-of-tolerance", "false", "no"):
        return "failed"
    raise HTTPException(status_code=400, detail=f"Result must be passed or failed (got '{value}')")


def _norm_performer(value) -> str:
    text = str(value or "").strip().lower()
    if text in ("vendor", "external", "outside", "third party", "third-party"):
        return "vendor"
    if text in ("internal", "in-house", "inhouse", "in house", "mmis"):
        return "internal"
    raise HTTPException(status_code=400, detail=f"Performed by must be internal or vendor (got '{value}')")


def _status_for(asset: CalibrationAsset, latest: CalibrationRecord | None) -> str:
    if latest is None:
        return "never"
    if latest.result == "failed":
        return "failed"
    days = (latest.next_due_date - date.today()).days
    if days < 0:
        return "overdue"
    if days <= DUE_SOON_DAYS:
        return "due_soon"
    return "ok"


def _latest(asset: CalibrationAsset) -> CalibrationRecord | None:
    return asset.records[0] if asset.records else None


def _file_out(f: CalibrationFile) -> dict:
    # Files are private: open them through the authenticated download endpoint, not a public /uploads link.
    return {
        "file_id": f.file_id,
        "filename": f.filename,
        "url": f"/calibration/files/{f.file_id}/download",
        "kind": f.kind,
    }


def _record_out(r: CalibrationRecord) -> dict:
    return {
        "record_id": r.record_id,
        "asset_id": r.asset_id,
        "calibration_date": r.calibration_date.isoformat(),
        "received_date": r.received_date.isoformat() if r.received_date else None,
        "next_due_date": r.next_due_date.isoformat(),
        "result": r.result,
        "performed_by": r.performed_by,
        "vendor_name": r.vendor_name,
        "certificate_number": r.certificate_number,
        "technician": r.technician,
        "notes": r.notes,
        "source": r.source,
        "indysoft_ref": r.indysoft_ref,
        "files": [_file_out(f) for f in r.files],
    }


def _asset_out(a: CalibrationAsset, with_records: bool = False) -> dict:
    latest = _latest(a)
    out = {
        "asset_id": a.asset_id,
        "asset_name": a.asset_name,
        "asset_tag": a.asset_tag,
        "serial_number": a.serial_number,
        "model": a.model,
        "description": a.description,
        "manufacturer": a.manufacturer,
        "project_name": a.project_name,
        "location": a.location,
        "interval_months": a.interval_months,
        "active": a.active,
        "indysoft_id": a.indysoft_id,
        "status": _status_for(a, latest),
        "last_calibration_date": latest.calibration_date.isoformat() if latest else None,
        "next_due_date": latest.next_due_date.isoformat() if latest else None,
        "days_until_due": (latest.next_due_date - date.today()).days if latest else None,
        "last_result": latest.result if latest else None,
        "last_performed_by": latest.performed_by if latest else None,
        "record_count": len(a.records),
    }
    if with_records:
        out["records"] = [_record_out(r) for r in a.records]
    return out


def _get_asset(db: Session, asset_id: int) -> CalibrationAsset:
    asset = db.query(CalibrationAsset).filter(CalibrationAsset.asset_id == asset_id).first()
    if not asset:
        raise HTTPException(status_code=404, detail="Calibration asset not found")
    return asset


def _get_record(db: Session, record_id: int) -> CalibrationRecord:
    rec = db.query(CalibrationRecord).filter(CalibrationRecord.record_id == record_id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Calibration record not found")
    return rec


def _clean(value) -> str | None:
    text = str(value).strip() if value is not None else ""
    return text or None


def _save_upload(upload_name: str, content: bytes) -> tuple[str, str]:
    ext = Path(upload_name or "").suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(status_code=400, detail=f"File type {ext or '(none)'} is not allowed")
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail=f"{upload_name} is larger than 25 MB")
    safe = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(upload_name).name)[:120] or f"file{ext}"
    stored = f"{uuid.uuid4().hex[:12]}_{safe}"
    (_upload_dir() / stored).write_bytes(content)
    return stored, f"/uploads/calibration/{stored}"


def _disk_path(url: str) -> Path | None:
    name = url.rsplit("/", 1)[-1]
    path = _upload_dir() / name
    return path if path.exists() else None


def _kind_for(filename: str, performed_by: str) -> str:
    ext = Path(filename).suffix.lower()
    if ext == ".txt":
        return "system_txt"
    if performed_by == "vendor":
        return "certificate"
    return "other"


def _technician_name(db: Session, payload: dict) -> str | None:
    emp = db.query(Employee).filter(Employee.employee_id == employee_id_from_token(payload)).first()
    return emp.employee_name if emp else None


def _regenerate_internal_certificate(db: Session, asset: CalibrationAsset, record: CalibrationRecord) -> None:
    """(Re)build the PDF certificate for an internal calibration from its txt files."""
    # Lazy import so a missing reportlab only disables certificates, not the whole API.
    from ..utils.calibration_pdf import build_internal_certificate_pdf

    for old in [f for f in record.files if f.kind == "generated_certificate"]:
        path = _disk_path(old.stored_url)
        if path:
            path.unlink(missing_ok=True)
        db.delete(old)
    db.flush()

    excerpts: list[tuple[str, str]] = []
    for f in record.files:
        if f.kind != "system_txt":
            continue
        path = _disk_path(f.stored_url)
        if path:
            excerpts.append((f.filename, path.read_text(encoding="utf-8", errors="replace")))

    pdf = build_internal_certificate_pdf(asset, record, record.technician, excerpts)
    name = f"Calibration_Certificate_{re.sub(r'[^A-Za-z0-9_-]+', '_', asset.asset_name)}_{record.calibration_date.isoformat()}.pdf"
    stored, url = _save_upload(name, pdf)
    db.add(CalibrationFile(record_id=record.record_id, filename=name, stored_url=url, kind="generated_certificate"))
    db.flush()


# ---------------------------------------------------------------- assets
@router.get("/summary")
def summary(request: Request, db: Session = Depends(get_db)):
    get_current_user(request)
    counts = {"total": 0, "ok": 0, "due_soon": 0, "overdue": 0, "failed": 0, "never": 0}
    for a in db.query(CalibrationAsset).filter(CalibrationAsset.active.is_(True)).all():
        counts["total"] += 1
        counts[_status_for(a, _latest(a))] += 1
    return counts


@router.get("/assets")
def list_assets(
    request: Request,
    q: Optional[str] = Query(None),
    project: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    include_inactive: bool = Query(False),
    db: Session = Depends(get_db),
):
    get_current_user(request)
    query = db.query(CalibrationAsset)
    if not include_inactive:
        query = query.filter(CalibrationAsset.active.is_(True))
    if project:
        query = query.filter(CalibrationAsset.project_name == project.strip())
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            CalibrationAsset.asset_name.ilike(like)
            | CalibrationAsset.asset_tag.ilike(like)
            | CalibrationAsset.serial_number.ilike(like)
            | CalibrationAsset.model.ilike(like)
        )
    rows = [_asset_out(a) for a in query.order_by(CalibrationAsset.asset_name).all()]
    if status:
        rows = [r for r in rows if r["status"] == status]
    return rows


@router.post("/assets")
def create_asset(data: dict, request: Request, db: Session = Depends(get_db)):
    admin = require_admin(request)
    name = _clean(data.get("asset_name"))
    if not name:
        raise HTTPException(status_code=400, detail="Asset name is required")
    existing = _find_asset_by_name(db, name)
    if existing:
        raise HTTPException(status_code=409, detail=f"'{existing.asset_name}' already exists")
    asset = CalibrationAsset(
        asset_name=name,
        asset_tag=_clean(data.get("asset_tag")),
        serial_number=_clean(data.get("serial_number")),
        model=_clean(data.get("model")),
        description=_clean(data.get("description")),
        manufacturer=_clean(data.get("manufacturer")) or "Keysight",
        project_name=_clean(data.get("project_name")) or "Keysight",
        location=_clean(data.get("location")),
        interval_months=int(data.get("interval_months") or 6),
        indysoft_id=_clean(data.get("indysoft_id")),
    )
    if asset.interval_months < 1:
        raise HTTPException(status_code=400, detail="Interval must be at least 1 month")
    db.add(asset)
    db.flush()
    log_action(db, admin, "create", "calibration_asset", asset.asset_id, f"Added calibration asset {asset.asset_name}")
    db.commit()
    db.refresh(asset)
    return _asset_out(asset)


@router.put("/assets/{asset_id}")
def update_asset(asset_id: int, data: dict, request: Request, db: Session = Depends(get_db)):
    admin = require_admin(request)
    asset = _get_asset(db, asset_id)
    for field in ("asset_name", "asset_tag", "serial_number", "model", "description", "manufacturer", "project_name", "location", "indysoft_id"):
        if field in data:
            value = _clean(data.get(field))
            if field == "asset_name" and not value:
                raise HTTPException(status_code=400, detail="Asset name is required")
            setattr(asset, field, value)
    if "active" in data:
        asset.active = bool(data["active"])
    if "interval_months" in data:
        months = int(data["interval_months"] or 6)
        if months < 1:
            raise HTTPException(status_code=400, detail="Interval must be at least 1 month")
        if months != asset.interval_months:
            asset.interval_months = months
            # Re-base due dates so the new cycle applies to existing records too.
            for rec in asset.records:
                rec.next_due_date = _default_due(rec.calibration_date, months, rec.performed_by, rec.source)
    log_action(db, admin, "update", "calibration_asset", asset.asset_id, f"Edited calibration asset {asset.asset_name}")
    db.commit()
    db.refresh(asset)
    return _asset_out(asset)


@router.get("/assets/{asset_id}")
def get_asset(asset_id: int, request: Request, db: Session = Depends(get_db)):
    get_current_user(request)
    return _asset_out(_get_asset(db, asset_id), with_records=True)


# ---------------------------------------------------------------- records
@router.post("/assets/{asset_id}/records")
async def add_record(
    asset_id: int,
    request: Request,
    calibration_date: str = Form(...),
    result: str = Form(...),
    performed_by: str = Form(...),
    vendor_name: Optional[str] = Form(None),
    certificate_number: Optional[str] = Form(None),
    next_due_date: Optional[str] = Form(None),
    technician: Optional[str] = Form(None),
    notes: Optional[str] = Form(None),
    files: list[UploadFile] = File(default=[]),
    db: Session = Depends(get_db),
):
    user = require_editor(request)
    asset = _get_asset(db, asset_id)
    cal_date = _parse_date(calibration_date)
    if cal_date is None:
        raise HTTPException(status_code=400, detail="Calibration date is required")
    if cal_date > date.today() + timedelta(days=1):
        raise HTTPException(status_code=400, detail="Calibration date can't be in the future")
    result = _norm_result(result)
    performer = _norm_performer(performed_by)
    vendor = _clean(vendor_name)
    if performer == "vendor" and not vendor:
        raise HTTPException(status_code=400, detail="Vendor name is required for vendor calibrations")

    uploads = [f for f in files if f and f.filename]
    if performer == "internal" and not any(Path(f.filename).suffix.lower() == ".txt" for f in uploads):
        raise HTTPException(
            status_code=400,
            detail="Internal calibrations need the system-generated .txt file(s) so MMIS can create the certificate.",
        )

    explicit_due = _parse_date(next_due_date)
    if explicit_due is not None and explicit_due <= cal_date:
        raise HTTPException(status_code=400, detail="Next due date must be after the calibration date")

    record = CalibrationRecord(
        asset_id=asset.asset_id,
        calibration_date=cal_date,
        received_date=date.today(),
        next_due_date=explicit_due or _default_due(cal_date, asset.interval_months, performer),
        result=result,
        performed_by=performer,
        vendor_name=vendor if performer == "vendor" else None,
        certificate_number=_clean(certificate_number),
        technician=_clean(technician) or (_technician_name(db, user) if performer == "internal" else None),
        notes=_clean(notes),
        source="mmis",
        created_by_employee_id=employee_id_from_token(user),
    )
    db.add(record)
    db.flush()
    if performer == "internal" and not record.certificate_number:
        record.certificate_number = f"MMIS-CAL-{record.record_id:06d}"

    for upload in uploads:
        content = await upload.read()
        _, url = _save_upload(upload.filename, content)
        db.add(CalibrationFile(record_id=record.record_id, filename=upload.filename, stored_url=url, kind=_kind_for(upload.filename, performer)))
    db.flush()
    db.refresh(record)

    if performer == "internal":
        _regenerate_internal_certificate(db, asset, record)

    log_action(
        db, user, "create", "calibration_record", record.record_id,
        f"Calibration {result} ({performer}) for {asset.asset_name} on {cal_date.isoformat()}",
    )
    db.commit()
    db.refresh(record)
    return _record_out(record)


@router.patch("/records/{record_id}")
def update_record(record_id: int, data: dict, request: Request, db: Session = Depends(get_db)):
    """Edit a record. Changing calibration_date moves the due date with it (e.g. vendor did the work
    on Friday, certificates arrived Tuesday)."""
    user = require_editor(request)
    record = _get_record(db, record_id)
    asset = record.asset
    changes = {}

    if "calibration_date" in data:
        new_date = _parse_date(data["calibration_date"])
        if new_date is None:
            raise HTTPException(status_code=400, detail="Calibration date is required")
        if new_date > date.today() + timedelta(days=1):
            raise HTTPException(status_code=400, detail="Calibration date can't be in the future")
        if new_date != record.calibration_date:
            changes["calibration_date"] = {"from": record.calibration_date.isoformat(), "to": new_date.isoformat()}
            record.calibration_date = new_date
            record.next_due_date = _default_due(new_date, asset.interval_months, record.performed_by, record.source)
    if "next_due_date" in data and _clean(data["next_due_date"]):
        # An explicit due date (e.g. the one printed on the vendor certificate) always wins.
        new_due = _parse_date(data["next_due_date"])
        if new_due <= record.calibration_date:
            raise HTTPException(status_code=400, detail="Next due date must be after the calibration date")
        if new_due != record.next_due_date:
            changes["next_due_date"] = {"from": record.next_due_date.isoformat(), "to": new_due.isoformat()}
            record.next_due_date = new_due
    if "result" in data:
        new_result = _norm_result(data["result"])
        if new_result != record.result:
            changes["result"] = {"from": record.result, "to": new_result}
            record.result = new_result
    if "vendor_name" in data and record.performed_by == "vendor":
        record.vendor_name = _clean(data["vendor_name"])
    if "technician" in data:
        record.technician = _clean(data["technician"])
    if "certificate_number" in data:
        record.certificate_number = _clean(data["certificate_number"])
    if "notes" in data:
        record.notes = _clean(data["notes"])

    if record.performed_by == "internal" and any(k in changes for k in ("calibration_date", "result", "next_due_date")):
        _regenerate_internal_certificate(db, asset, record)

    if changes:
        log_action(
            db, user, "update", "calibration_record", record.record_id,
            f"Edited calibration for {asset.asset_name}: {', '.join(changes)}",
            {"changes": changes},
        )
    db.commit()
    db.refresh(record)
    return _record_out(record)


@router.post("/records/{record_id}/files")
async def add_files(
    record_id: int,
    request: Request,
    files: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
):
    user = require_editor(request)
    record = _get_record(db, record_id)
    added = 0
    for upload in files:
        if not upload.filename:
            continue
        content = await upload.read()
        _, url = _save_upload(upload.filename, content)
        db.add(CalibrationFile(record_id=record.record_id, filename=upload.filename, stored_url=url, kind=_kind_for(upload.filename, record.performed_by)))
        added += 1
    db.flush()
    db.refresh(record)
    if record.performed_by == "internal":
        _regenerate_internal_certificate(db, record.asset, record)
    log_action(db, user, "update", "calibration_record", record.record_id, f"Added {added} file(s) to calibration for {record.asset.asset_name}")
    db.commit()
    db.refresh(record)
    return _record_out(record)


@router.delete("/files/{file_id}")
def delete_file(file_id: int, request: Request, db: Session = Depends(get_db)):
    admin = require_admin(request)
    f = db.query(CalibrationFile).filter(CalibrationFile.file_id == file_id).first()
    if not f:
        raise HTTPException(status_code=404, detail="File not found")
    path = _disk_path(f.stored_url)
    if path:
        path.unlink(missing_ok=True)
    log_action(db, admin, "delete", "calibration_file", file_id, f"Removed calibration file {f.filename}")
    db.delete(f)
    db.commit()
    return {"ok": True}


@router.delete("/records/{record_id}")
def delete_record(record_id: int, request: Request, db: Session = Depends(get_db)):
    admin = require_admin(request)
    record = _get_record(db, record_id)
    for f in record.files:
        path = _disk_path(f.stored_url)
        if path:
            path.unlink(missing_ok=True)
    log_action(db, admin, "delete", "calibration_record", record_id, f"Deleted calibration record for {record.asset.asset_name} ({record.calibration_date})")
    db.delete(record)
    db.commit()
    return {"ok": True}


# ---------------------------------------------------------------- certificate reading + label
@router.post("/parse-certificate")
async def parse_certificate(request: Request, file: UploadFile = File(...)):
    """Read a certificate / label PDF and suggest the calibration date, certificate number, result,
    serial number, etc. Nothing is saved; the form shows these for confirmation."""
    require_editor(request)
    if Path(file.filename or "").suffix.lower() != ".pdf":
        raise HTTPException(status_code=400, detail="Only PDF certificates can be read automatically")
    content = await file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="File is larger than 25 MB")
    from ..utils.calibration_parse import parse_certificate_pdf

    try:
        parsed = parse_certificate_pdf(content)
    except RuntimeError:
        raise HTTPException(status_code=501, detail="Automatic reading isn't available on this server (install pypdf). Enter the details manually.")
    except Exception:
        raise HTTPException(status_code=422, detail="Couldn't read this PDF. Enter the details manually.")
    if not parsed.get("format"):
        raise HTTPException(status_code=422, detail="Unrecognised certificate layout. Enter the details manually.")
    return parsed


@router.get("/files/{file_id}/download")
def download_file(file_id: int, request: Request, db: Session = Depends(get_db)):
    """Certificates and system files are only available to signed-in users."""
    from fastapi.responses import FileResponse
    import mimetypes

    get_current_user(request)
    f = db.query(CalibrationFile).filter(CalibrationFile.file_id == file_id).first()
    if not f:
        raise HTTPException(status_code=404, detail="File not found")
    path = _disk_path(f.stored_url)
    if not path:
        raise HTTPException(status_code=404, detail="The file is missing on the server")
    media_type = mimetypes.guess_type(f.filename)[0] or "application/octet-stream"
    return FileResponse(path, media_type=media_type, filename=f.filename, content_disposition_type="inline")


MAX_BULK_LABELS = 500


@router.get("/labels")
def bulk_labels(
    request: Request,
    scope: Optional[str] = Query(None, description="calibrated_this_month | calibrated_last_30 | due_this_month"),
    asset_ids: Optional[str] = Query(None, description="comma-separated asset ids"),
    project: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """One PDF with a sticker per system (page per label) for the latest calibration of each asset."""
    from fastapi.responses import Response
    from ..utils.calibration_pdf import build_labels_pdf

    get_current_user(request)
    today = date.today()
    query = db.query(CalibrationAsset).filter(CalibrationAsset.active.is_(True))
    if project:
        query = query.filter(CalibrationAsset.project_name == project.strip())
    if asset_ids:
        try:
            ids = [int(x) for x in asset_ids.split(",") if x.strip()]
        except ValueError:
            raise HTTPException(status_code=400, detail="asset_ids must be numbers separated by commas")
        query = query.filter(CalibrationAsset.asset_id.in_(ids))
    elif scope not in ("calibrated_this_month", "calibrated_last_30", "due_this_month"):
        raise HTTPException(status_code=400, detail="Choose a scope or pass asset_ids")

    labels = []
    for asset in query.order_by(CalibrationAsset.asset_name).all():
        latest = _latest(asset)
        if latest is None:
            continue
        if not asset_ids:
            if scope == "calibrated_this_month" and (latest.calibration_date.year, latest.calibration_date.month) != (today.year, today.month):
                continue
            if scope == "calibrated_last_30" and not (0 <= (today - latest.calibration_date).days <= 30):
                continue
            if scope == "due_this_month" and (latest.next_due_date.year, latest.next_due_date.month) != (today.year, today.month):
                continue
        who = latest.technician if latest.performed_by == "internal" else (latest.vendor_name or "Vendor")
        labels.append((asset, latest, who))
    if not labels:
        raise HTTPException(status_code=404, detail="No labels match that selection")
    if len(labels) > MAX_BULK_LABELS:
        raise HTTPException(status_code=400, detail=f"That is {len(labels)} labels; print at most {MAX_BULK_LABELS} at a time")
    pdf = build_labels_pdf(labels)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="Calibration_Labels_{today.isoformat()}.pdf"'},
    )


@router.get("/records/{record_id}/label")
def record_label(record_id: int, request: Request, db: Session = Depends(get_db)):
    """Printable calibration sticker (I.D., last cal, due date, performed by)."""
    from fastapi.responses import Response
    from ..utils.calibration_pdf import build_label_pdf

    get_current_user(request)
    record = _get_record(db, record_id)
    who = record.technician if record.performed_by == "internal" else (record.vendor_name or "Vendor")
    pdf = build_label_pdf(record.asset, record, who)
    name = f"Calibration_Label_{re.sub(r'[^A-Za-z0-9_-]+', '_', record.asset.asset_name)}.pdf"
    return Response(content=pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="{name}"'})


# ---------------------------------------------------------------- IndySoft import
def _alias(fieldnames):
    mapping = {re.sub(r"[^a-z0-9]", "", (k or "").lower()): k for k in fieldnames}

    def pick(row: dict, *names: str):
        for name in names:
            key = mapping.get(re.sub(r"[^a-z0-9]", "", name.lower()))
            if key is not None and row.get(key) is not None and str(row[key]).strip() != "":
                return str(row[key]).strip()
        return None

    return pick


@router.post("/import")
async def import_indysoft(
    request: Request,
    csv_file: UploadFile = File(...),
    files: list[UploadFile] = File(default=[]),
    db: Session = Depends(get_db),
):
    """Import IndySoft calibration history. Existing MMIS data is never overwritten: duplicates
    (same asset + calibration date + IndySoft ref/result) are skipped.

    CSV columns (names are flexible): Asset Name, Asset Tag, Serial Number, Model, Manufacturer,
    Project, Calibration Date, Result, Performed By, Vendor, Technician, Notes, IndySoft Ref,
    Next Due, Files (semicolon-separated file names that were uploaded alongside the CSV)."""
    admin = require_admin(request)
    raw = await csv_file.read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("latin-1")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise HTTPException(status_code=400, detail="CSV has no header row")
    pick = _alias(reader.fieldnames)

    uploaded: dict[str, bytes] = {}
    for f in files:
        if f and f.filename:
            uploaded[Path(f.filename).name.lower()] = await f.read()

    assets_created = records_created = skipped = files_attached = 0
    errors: list[dict] = []

    # Look assets up in memory: one query for the whole file instead of several per row.
    by_name: dict[str, CalibrationAsset] = {}
    by_tag: dict[str, CalibrationAsset] = {}
    by_serial: dict[str, CalibrationAsset] = {}
    seen_records: dict[int, set] = {}

    def _index_asset(a: CalibrationAsset) -> None:
        for key in (_norm_name(a.asset_name), _norm_name(a.indysoft_id)):
            if key:
                by_name.setdefault(key, a)
        if a.asset_tag:
            by_tag.setdefault(a.asset_tag, a)
        if a.serial_number:
            by_serial.setdefault(a.serial_number, a)

    for existing_asset in db.query(CalibrationAsset).all():
        _index_asset(existing_asset)

    for index, row in enumerate(reader, start=2):
        try:
            name = pick(row, "asset name", "asset", "equipment", "equipment id", "asset id", "name")
            if not name:
                raise HTTPException(status_code=400, detail="Missing asset name")
            cal_date = _parse_date(pick(row, "calibration date", "date calibrated", "cal date", "date", "performed date"))
            if cal_date is None:
                raise HTTPException(status_code=400, detail="Missing calibration date")
            result = _norm_result(pick(row, "result", "status", "pass fail", "outcome") or "passed")
            performer = _norm_performer(pick(row, "performed by", "calibrated by", "type", "performer") or ("vendor" if pick(row, "vendor", "vendor name", "lab") else "internal"))
            cert_no = pick(row, "certificate number", "certificate #", "cert #", "cert number", "cert no")
            ref = pick(row, "indysoft ref", "indysoft id", "record id", "cal id", "reference") or cert_no

            tag = pick(row, "asset tag", "tag")
            serial = pick(row, "serial number", "serial", "sn")
            asset = by_name.get(_norm_name(name))
            if not asset and tag:
                asset = by_tag.get(tag)
            if not asset and serial:
                asset = by_serial.get(serial)
            if not asset:
                asset = CalibrationAsset(
                    asset_name=name,
                    asset_tag=tag,
                    serial_number=serial,
                    model=pick(row, "model", "model number"),
                    description=pick(row, "description"),
                    manufacturer=pick(row, "manufacturer") or "Keysight",
                    project_name=pick(row, "project", "project name") or "Keysight",
                    location=pick(row, "location"),
                    interval_months=6,
                    indysoft_id=pick(row, "indysoft asset id", "indysoft id") or name,
                )
                db.add(asset)
                db.flush()
                assets_created += 1
                _index_asset(asset)

            seen = seen_records.get(asset.asset_id)
            if seen is None:
                seen = seen_records[asset.asset_id] = {
                    (r.calibration_date, r.indysoft_ref or None, r.result)
                    for r in db.query(CalibrationRecord).filter(CalibrationRecord.asset_id == asset.asset_id).all()
                }
            # Duplicate = same asset + date + (same IndySoft ref, or same result when there is no ref)
            if any(d == cal_date and ((ref and r == ref) or (not ref and res == result)) for d, r, res in seen):
                skipped += 1
                continue
            seen.add((cal_date, ref, result))

            next_due = _parse_date(pick(row, "next due", "next due date", "due date", "next calibration"))
            record = CalibrationRecord(
                asset_id=asset.asset_id,
                calibration_date=cal_date,
                received_date=cal_date,
                next_due_date=next_due or _default_due(cal_date, asset.interval_months, performer, "indysoft"),
                result=result,
                performed_by=performer,
                vendor_name=pick(row, "vendor", "vendor name", "lab") if performer == "vendor" else None,
                certificate_number=cert_no,
                technician=pick(row, "technician", "service technician", "calibrated by name"),
                notes=pick(row, "notes", "comments", "remarks"),
                source="indysoft",
                indysoft_ref=ref,
                created_by_employee_id=employee_id_from_token(admin),
            )
            db.add(record)
            db.flush()
            records_created += 1

            for fname in [x.strip() for x in (pick(row, "files", "attachments", "file") or "").split(";") if x.strip()]:
                content = uploaded.get(Path(fname).name.lower())
                if content is None:
                    errors.append({"row": index, "error": f"File not uploaded: {fname}"})
                    continue
                _, url = _save_upload(fname, content)
                db.add(CalibrationFile(record_id=record.record_id, filename=Path(fname).name, stored_url=url, kind=_kind_for(fname, performer)))
                files_attached += 1
        except HTTPException as exc:
            errors.append({"row": index, "error": exc.detail})
            skipped += 1

    log_action(
        db, admin, "create", "calibration_import", None,
        f"Calibration history import: {records_created} records, {assets_created} assets, {files_attached} files",
    )
    db.commit()
    return {
        "assets_created": assets_created,
        "records_created": records_created,
        "files_attached": files_attached,
        "skipped": skipped,
        "error_count": len(errors),
        "errors": errors[:50],
        "message": (
            f"Imported {records_created} records ({assets_created} new assets, {files_attached} files); "
            f"{skipped} skipped" + (f", {len(errors)} row issues" if errors else "")
        ),
    }
