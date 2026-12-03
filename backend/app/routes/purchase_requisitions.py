# backend/app/routes/purchase_requisitions.py
"""Purchase requisitions (PR) for low-stock inventory items."""
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from .. import models, schemas
from ..database import get_db
from ..utils.auth_deps import employee_id_from_token, get_current_user, require_admin
from ..utils.audit import log_action

router = APIRouter(prefix="/purchase-requisitions", tags=["Purchase Requisitions"])


def _serialize(row: models.PurchaseRequisition, item: models.Inventory | None = None, raiser: models.Employee | None = None):
    return {
        "pr_id": row.pr_id,
        "item_id": row.item_id,
        "pr_number": row.pr_number,
        "quantity_requested": row.quantity_requested,
        "details": row.details,
        "vendor": row.vendor,
        "status": row.status,
        "raised_by_employee_id": row.raised_by_employee_id,
        "raised_by_name": raiser.employee_name if raiser else None,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
        "item_name": item.item_name if item else None,
        "item_part_number": item.item_part_number if item else None,
        "project_name": item.project_name if item else None,
        "test_area": item.test_area if item else None,
    }


def _get_or_404(db: Session, pr_id: int) -> models.PurchaseRequisition:
    row = db.query(models.PurchaseRequisition).filter(models.PurchaseRequisition.pr_id == pr_id).first()
    if not row:
        raise HTTPException(status_code=404, detail="Purchase requisition not found")
    return row


@router.get("/", response_model=list[schemas.PurchaseRequisitionOut])
def list_purchase_requisitions(
    request: Request,
    item_id: int | None = Query(None),
    status: str | None = Query(None, description="open | ordered | received | cancelled"),
    active_only: bool = Query(False, description="If true, only open + ordered"),
    db: Session = Depends(get_db),
):
    get_current_user(request)
    query = db.query(models.PurchaseRequisition)
    if item_id is not None:
        query = query.filter(models.PurchaseRequisition.item_id == item_id)
    if status:
        query = query.filter(models.PurchaseRequisition.status == status.strip().lower())
    elif active_only:
        query = query.filter(models.PurchaseRequisition.status.in_(("open", "ordered")))

    rows = query.order_by(models.PurchaseRequisition.created_at.desc(), models.PurchaseRequisition.pr_id.desc()).all()
    if not rows:
        return []

    item_ids = {r.item_id for r in rows}
    emp_ids = {r.raised_by_employee_id for r in rows if r.raised_by_employee_id}
    items = {
        i.item_id: i
        for i in db.query(models.Inventory).filter(models.Inventory.item_id.in_(item_ids)).all()
    }
    employees = {
        e.employee_id: e
        for e in db.query(models.Employee).filter(models.Employee.employee_id.in_(emp_ids)).all()
    } if emp_ids else {}

    return [
        _serialize(row, items.get(row.item_id), employees.get(row.raised_by_employee_id))
        for row in rows
    ]


@router.get("/{pr_id}", response_model=schemas.PurchaseRequisitionOut)
def get_purchase_requisition(pr_id: int, request: Request, db: Session = Depends(get_db)):
    get_current_user(request)
    row = _get_or_404(db, pr_id)
    item = db.query(models.Inventory).filter(models.Inventory.item_id == row.item_id).first()
    raiser = None
    if row.raised_by_employee_id:
        raiser = (
            db.query(models.Employee)
            .filter(models.Employee.employee_id == row.raised_by_employee_id)
            .first()
        )
    return _serialize(row, item, raiser)


@router.post("/", response_model=schemas.PurchaseRequisitionOut, status_code=201)
def create_purchase_requisition(
    payload: schemas.PurchaseRequisitionCreate,
    request: Request,
    db: Session = Depends(get_db),
):
    user = require_admin(request)
    employee_id = employee_id_from_token(user)

    item = db.query(models.Inventory).filter(models.Inventory.item_id == payload.item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Inventory item not found")

    row = models.PurchaseRequisition(
        item_id=payload.item_id,
        pr_number=payload.pr_number,
        quantity_requested=payload.quantity_requested,
        details=payload.details,
        vendor=payload.vendor,
        status=payload.status or "open",
        raised_by_employee_id=employee_id,
    )
    db.add(row)
    db.flush()
    log_action(
        db,
        user,
        "pr.create",
        "purchase_requisition",
        str(row.pr_id),
        f"Raised PR {row.pr_number or row.pr_id} for {item.item_name} (qty {row.quantity_requested})",
        {
            "item_id": row.item_id,
            "pr_number": row.pr_number,
            "quantity_requested": row.quantity_requested,
            "status": row.status,
        },
    )
    db.commit()
    db.refresh(row)
    raiser = db.query(models.Employee).filter(models.Employee.employee_id == employee_id).first()
    return _serialize(row, item, raiser)


@router.put("/{pr_id}", response_model=schemas.PurchaseRequisitionOut)
def update_purchase_requisition(
    pr_id: int,
    payload: schemas.PurchaseRequisitionUpdate,
    request: Request,
    db: Session = Depends(get_db),
):
    user = require_admin(request)
    row = _get_or_404(db, pr_id)
    data = payload.dict(exclude_unset=True)
    for key, value in data.items():
        setattr(row, key, value)

    item = db.query(models.Inventory).filter(models.Inventory.item_id == row.item_id).first()
    log_action(
        db,
        user,
        "pr.update",
        "purchase_requisition",
        str(row.pr_id),
        f"Updated PR {row.pr_number or row.pr_id} ({row.status})",
        data,
    )
    db.commit()
    db.refresh(row)
    raiser = None
    if row.raised_by_employee_id:
        raiser = (
            db.query(models.Employee)
            .filter(models.Employee.employee_id == row.raised_by_employee_id)
            .first()
        )
    return _serialize(row, item, raiser)
