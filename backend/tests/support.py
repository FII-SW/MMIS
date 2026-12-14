"""Test helper: run real routers against an in-memory SQLite database, signed in as a Super Admin.
Needs no PostgreSQL server. Used by the tests that exercise API routes."""
import tempfile
from pathlib import Path

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import models, models_calibration  # noqa: F401  (register tables)
from app.database import Base, get_db

ADMIN = {"employee_id": None, "role": "superadmin", "sub": "test"}


def make_client(router, *route_modules):
    """Returns (client, SessionFactory). `route_modules` get their auth helpers replaced by the test admin."""
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine)

    def override_db():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    for module in route_modules:
        for name in ("get_current_user", "require_editor", "require_admin", "require_super_admin"):
            if hasattr(module, name):
                setattr(module, name, lambda request: ADMIN)
        if hasattr(module, "employee_id_from_token"):
            module.employee_id_from_token = lambda user: None

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = override_db
    return TestClient(app), Session


def use_temp_uploads(calibration_module) -> Path:
    """Send calibration files to a throwaway folder."""
    folder = Path(tempfile.mkdtemp(prefix="mmis_cal_"))
    calibration_module._upload_dir = lambda: folder
    return folder
