"""Small read-only config the frontend needs for every signed-in user (e.g. app-launcher links)."""
from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from ..database import get_db
from ..utils.app_settings import get_setting
from ..utils.auth_deps import get_current_user

router = APIRouter(prefix="/app-config", tags=["App config"])


@router.get("/links")
def linked_app_links(request: Request, db: Session = Depends(get_db)):
    """Addresses for the header app launcher. Empty means 'use the built-in default'."""
    get_current_user(request)
    return {"l6_dashboard_url": get_setting(db, "l6_dashboard_url").strip()}
