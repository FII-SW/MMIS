# backend/app/main.py
# ----------------------------------------------------------
# FastAPI entrypoint: initializes DB, includes routers,
# and sets up middleware.
# ----------------------------------------------------------
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import inspect, text
from sqlalchemy.exc import ProgrammingError
from .database import Base, engine
from .routes import admin, checklist_admin, notifications, employees, inventory, transactions, reports, alerts, activity, fixtures, documents, maintenance, pm_workflow, pm_dashboard, pm_report, servers, purchase_requisitions, calibration, app_config, tickets
from . import models_calibration  # noqa: F401  (registers calibration tables for create_all)
from . import auth
from .utils.scheduler import start_scheduler, stop_scheduler
from .utils.protected_static import ProtectedStaticFiles
import os
import atexit

app = FastAPI(title="Machine Maintenance Inventory System (MMIS)")

# Must not equal a job lock key in utils/pm_jobs.py (crc32 of the job id).
MIGRATION_LOCK_ID = 73_210_001


def ensure_project_documents_columns():
    """Backward-compatible migration for project_documents table columns."""
    inspector = inspect(engine)
    try:
        columns = {col["name"] for col in inspector.get_columns("project_documents")}
    except Exception:
        # Table may not exist yet in first boot; create_all handles that.
        return

    with engine.begin() as conn:
        if "is_pinned" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE project_documents "
                    "ADD COLUMN is_pinned BOOLEAN NOT NULL DEFAULT FALSE"
                )
            )
        if "pinned_at" not in columns:
            conn.execute(
                text("ALTER TABLE project_documents ADD COLUMN pinned_at TIMESTAMP WITH TIME ZONE")
            )
        if "document_scope" not in columns:
            conn.execute(
                text(
                    "ALTER TABLE project_documents "
                    "ADD COLUMN document_scope VARCHAR(20) NOT NULL DEFAULT 'project'"
                )
            )
        # Allow null project_name for common documents.
        try:
            conn.execute(text("ALTER TABLE project_documents ALTER COLUMN project_name DROP NOT NULL"))
        except Exception:
            # Ignore when database/user doesn't allow alter or column already nullable.
            pass


def ensure_fixture_descriptor_columns():
    """Backward-compatible migration for fixture manufacturer / production line / lifecycle / category."""
    _add_missing_columns(
        "fixtures",
        {
            "manufacturer": "VARCHAR(100)",
            "production_line": "VARCHAR(50)",
            "lifecycle_status": "VARCHAR(20) NOT NULL DEFAULT 'production'",
            "hold_reason": "VARCHAR(20)",
            "category": "VARCHAR(40)",
        },
    )
    # Widen name/serial — long project names were clipped (e.g. "Zebra Beac_…" missing the h).
    try:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE fixtures ALTER COLUMN fixture_name TYPE VARCHAR(150)"))
            conn.execute(
                text("ALTER TABLE fixtures ALTER COLUMN fixture_serial_number TYPE VARCHAR(100)")
            )
    except Exception:
        pass


def _fixture_name_stem(test_area: str) -> str:
    area = (test_area or "").strip()
    if "_" not in area:
        return area
    prefix, suffix = area.rsplit("_", 1)
    if suffix in ("Agora", "Mobo") and prefix:
        return prefix
    return area


def repair_truncated_fixture_names():
    """Rebuild Project_[Stem_Category|TestArea]_NN names clipped by an old short VARCHAR."""
    import re

    from . import models
    from .database import SessionLocal

    db = SessionLocal()
    try:
        updated = 0
        for fx in db.query(models.Fixture).all():
            project = (fx.project_name or "").strip()
            area = (fx.test_area or "").strip()
            name = (fx.fixture_name or "").strip()
            category = (getattr(fx, "category", None) or "").strip()
            if not project or not area or not name:
                continue
            # Soft-fill category from compound test areas (FBT_Agora → Agora) when missing.
            if not category and "_" in area:
                _, maybe = area.rsplit("_", 1)
                if maybe in ("Agora", "Mobo"):
                    category = maybe
                    fx.category = category
                    updated += 1
            match = re.search(r"_(\d+)$", name)
            if not match:
                continue
            number = match.group(1)
            if category:
                stem = _fixture_name_stem(area)
                correct = f"{project}_{stem}_{category}_{number}"
                expected_tail = f"_{stem}_{category}_{number}"
            else:
                correct = f"{project}_{area}_{number}"
                expected_tail = f"_{area}_{number}"
            if not name.endswith(expected_tail):
                continue
            if name == correct or len(correct) > 150:
                continue
            # Truncated / mangled prefix of the same naming pattern.
            if len(name) < len(correct) or not name.startswith(project):
                fx.fixture_name = correct
                updated += 1
        if updated:
            db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


def _add_missing_columns(table: str, definitions: dict[str, str]):
    """ALTER TABLE ... ADD COLUMN for each column not present yet."""
    inspector = inspect(engine)
    try:
        columns = {col["name"] for col in inspector.get_columns(table)}
    except Exception:
        return
    missing = [
        f"ALTER TABLE {table} ADD COLUMN IF NOT EXISTS {name} {ddl};"
        for name, ddl in definitions.items()
        if name not in columns
    ]
    if not missing:
        return
    try:
        with engine.begin() as conn:
            for statement in missing:
                conn.execute(text(statement))
    except ProgrammingError as exc:
        if "must be owner" not in str(exc):
            raise
        raise RuntimeError(
            f"The MMIS database user doesn't own the '{table}' table, so it can't add new columns. "
            f"Run this once as the postgres user, then restart mmis-backend:\n" + "\n".join(missing)
        ) from None


def ensure_pm_workflow_columns():
    """Backward-compatible migration for PM pause, void/edit audit and PM-linked parts."""
    created_at_missing = False
    try:
        created_at_missing = "created_at" not in {
            col["name"] for col in inspect(engine).get_columns("fixtures")
        }
    except Exception:
        pass

    _add_missing_columns(
        "fixtures",
        {
            # Existing fixtures keep NULL (their PM clock starts at the tracking start date).
            "created_at": "TIMESTAMP WITH TIME ZONE",
            "pm_paused": "BOOLEAN NOT NULL DEFAULT FALSE",
            "pm_pause_reason": "VARCHAR(255)",
            "pm_paused_at": "TIMESTAMP WITH TIME ZONE",
            "pm_paused_by_employee_id": "INTEGER REFERENCES employees(employee_id)",
            "pm_resumed_at": "TIMESTAMP WITH TIME ZONE",
        },
    )
    if created_at_missing:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE fixtures ALTER COLUMN created_at SET DEFAULT now()"))

    _add_missing_columns(
        "fixture_pm_records",
        {
            "voided": "BOOLEAN NOT NULL DEFAULT FALSE",
            "voided_at": "TIMESTAMP WITH TIME ZONE",
            "voided_by_employee_id": "INTEGER REFERENCES employees(employee_id)",
            "void_reason": "TEXT",
            "edited_at": "TIMESTAMP WITH TIME ZONE",
            "edited_by_employee_id": "INTEGER REFERENCES employees(employee_id)",
            "maintenance_type": "VARCHAR(20)",
            "activation_counter": "BIGINT",
            "commodity_replacement": "TEXT",
            "downtime_minutes": "INTEGER",
            "board_serial_number": "VARCHAR(100)",
            "board_gpn": "VARCHAR(100)",
            "board_test_status": "VARCHAR(20)",
            "board_test_screenshot_url": "VARCHAR(500)",
        },
    )
    _add_missing_columns(
        "transactions",
        {"pm_id": "INTEGER REFERENCES fixture_pm_records(pm_id)"},
    )
    # ADD COLUMN does not create the model's index; the dashboard filters PMs by date range.
    with engine.begin() as conn:
        conn.execute(text("CREATE INDEX IF NOT EXISTS ix_transactions_pm_id ON transactions (pm_id)"))
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_fixture_pm_records_performed_at "
                "ON fixture_pm_records (performed_at)"
            )
        )


def ensure_employee_access_level_allows_viewer():
    """Signup creates Viewer accounts; older DBs only allowed user/admin in a CHECK constraint."""
    with engine.begin() as conn:
        try:
            rows = conn.execute(
                text(
                    """
                    SELECT con.conname, pg_get_constraintdef(con.oid) AS def
                    FROM pg_constraint con
                    JOIN pg_class rel ON rel.oid = con.conrelid
                    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
                    WHERE nsp.nspname = current_schema()
                      AND rel.relname = 'employees'
                      AND con.contype = 'c'
                      AND pg_get_constraintdef(con.oid) ILIKE '%employee_access_level%'
                    """
                )
            ).fetchall()
        except Exception:
            return

        # Already allows viewer — leave alone.
        if any(row[1] and "viewer" in row[1].lower() for row in rows):
            return

        for name, _def in rows:
            if not name:
                continue
            conn.execute(text(f'ALTER TABLE employees DROP CONSTRAINT IF EXISTS "{name}"'))

        # Accept viewer / user / admin / superadmin (and common legacy spellings).
        conn.execute(
            text(
                """
                ALTER TABLE employees
                ADD CONSTRAINT employees_employee_access_level_check
                CHECK (
                    employee_access_level IS NULL
                    OR lower(
                        replace(replace(replace(employee_access_level, '_', ''), '-', ''), ' ', '')
                    ) IN ('viewer', 'user', 'admin', 'superadmin')
                )
                """
            )
        )


def ensure_super_admin_columns():
    """Backward-compatible migration for account deactivation and PM assignments."""
    _add_missing_columns(
        "employees",
        {
            "employee_active": "BOOLEAN NOT NULL DEFAULT TRUE",
            "employee_must_change_password": "BOOLEAN NOT NULL DEFAULT FALSE",
            "password_reset_token_hash": "VARCHAR(64)",
            "password_reset_expires_at": "TIMESTAMP WITH TIME ZONE",
        },
    )
    _add_missing_columns(
        "fixtures",
        {
            "pm_assigned_employee_id": "INTEGER REFERENCES employees(employee_id)",
            "pm_assigned_at": "TIMESTAMP WITH TIME ZONE",
            "pm_assigned_by_employee_id": "INTEGER REFERENCES employees(employee_id)",
            "pm_cadence_override": "VARCHAR(20)",
        },
    )
    with engine.begin() as conn:
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_fixtures_pm_assigned_employee_id "
                "ON fixtures (pm_assigned_employee_id)"
            )
        )
        conn.execute(
            text(
                "CREATE INDEX IF NOT EXISTS ix_employees_password_reset_token_hash "
                "ON employees (password_reset_token_hash)"
            )
        )
    ensure_employee_access_level_allows_viewer()


def _seed_fixtures(conn, project: str, test_area: str, names: list[str]):
    """Insert missing fixtures for a project/test area (idempotent)."""
    for name in names:
        exists = conn.execute(
            text(
                "SELECT 1 FROM fixtures "
                "WHERE project_name = :project AND fixture_name = :name "
                "LIMIT 1"
            ),
            {"project": project, "name": name},
        ).first()
        if exists:
            continue
        conn.execute(
            text(
                "INSERT INTO fixtures (fixture_name, test_area, project_name) "
                "VALUES (:name, :area, :project)"
            ),
            {"name": name, "area": test_area, "project": project},
        )


def ensure_ic_programming():
    """Rename legacy Hi-Lo → IC Programming and seed programmer machines."""
    from .utils.inventory_rules import (
        IC_PROGRAMMING_LEGACY_NAME,
        IC_PROGRAMMING_MACHINES,
        IC_PROGRAMMING_PROJECT,
        IC_PROGRAMMING_TEST_AREA,
    )

    tables_columns = (
        ("inventory", "project_name"),
        ("fixtures", "project_name"),
        ("transactions", "project_name"),
        ("fixture_pm_records", "project_name"),
        ("project_documents", "project_name"),
    )
    inspector = inspect(engine)
    with engine.begin() as conn:
        for table, column in tables_columns:
            try:
                cols = {c["name"] for c in inspector.get_columns(table)}
            except Exception:
                continue
            if column not in cols:
                continue
            conn.execute(
                text(
                    f"UPDATE {table} SET {column} = :new "
                    f"WHERE {column} = :old"
                ),
                {"new": IC_PROGRAMMING_PROJECT, "old": IC_PROGRAMMING_LEGACY_NAME},
            )

        try:
            fixture_cols = {c["name"] for c in inspector.get_columns("fixtures")}
        except Exception:
            return
        if "fixture_name" not in fixture_cols:
            return

        _seed_fixtures(
            conn,
            IC_PROGRAMMING_PROJECT,
            IC_PROGRAMMING_TEST_AREA,
            list(IC_PROGRAMMING_MACHINES),
        )


def ensure_keysight_fixtures():
    """Seed Keysight_3070_01 … Keysight_3070_70 for Monthly PM (DOC-001523)."""
    from .utils.inventory_rules import (
        KEYSIGHT_PROJECT,
        KEYSIGHT_TEST_AREA,
        keysight_fixture_names,
    )

    inspector = inspect(engine)
    try:
        fixture_cols = {c["name"] for c in inspector.get_columns("fixtures")}
    except Exception:
        return
    if "fixture_name" not in fixture_cols:
        return

    with engine.begin() as conn:
        _seed_fixtures(
            conn,
            KEYSIGHT_PROJECT,
            KEYSIGHT_TEST_AREA,
            keysight_fixture_names(),
        )


def ensure_servers_columns():
    """Additive columns for FBT server inventory (existing tables keep rows)."""
    _add_missing_columns(
        "servers",
        {
            "mac_address": "VARCHAR(50)",
            "os_type": "VARCHAR(50)",
            "os_version": "VARCHAR(50)",
            "line": "VARCHAR(50)",
            "cpu": "VARCHAR(100)",
            "memory": "VARCHAR(100)",
            "storage": "VARCHAR(100)",
            "status": "VARCHAR(20) NOT NULL DEFAULT 'production'",
            "testhead_mac_address": "VARCHAR(50)",
        },
    )


def ensure_keysight_servers():
    """Load the Keysight project server list. Existing filled fields are left as they are."""
    import json
    from pathlib import Path

    inspector = inspect(engine)
    try:
        columns = {col["name"] for col in inspector.get_columns("servers")}
    except Exception:
        return
    if "testhead_mac_address" not in columns:
        return

    path = Path(__file__).resolve().parent / "data" / "keysight_servers.json"
    rows = json.loads(path.read_text(encoding="utf-8"))
    project = "Keysight"
    area = "Keysight"
    with engine.begin() as conn:
        # Earlier loads stored this list under another project. Move those rows onto Keysight.
        conn.execute(
            text(
                "UPDATE servers SET project_name = :project "
                "WHERE project_name <> :project AND test_area = :area "
                "AND server_model LIKE 'KEYSIGHT%' "
                "AND NOT EXISTS ("
                "SELECT 1 FROM servers AS kept "
                "WHERE kept.project_name = :project AND kept.test_area = :area "
                "AND kept.server_model = servers.server_model)"
            ),
            {"project": project, "area": area},
        )
        conn.execute(
            text(
                "DELETE FROM servers WHERE project_name <> :project AND test_area = :area "
                "AND server_model LIKE 'KEYSIGHT%'"
            ),
            {"project": project, "area": area},
        )
        existing = {
            row[0]: row[1]
            for row in conn.execute(
                text(
                    "SELECT server_model, server_id FROM servers "
                    "WHERE project_name = :project AND test_area = :area"
                ),
                {"project": project, "area": area},
            )
        }
        for row in rows:
            keysight_id = row["keysight_id"]
            params = {
                "project": project,
                "area": area,
                "model": keysight_id,
                "ip": row["pc_ip"],
                "testhead": row["testhead_mac"],
                "pc_mac": row["pc_mac"],
            }
            if keysight_id not in existing:
                conn.execute(
                    text(
                        "INSERT INTO servers "
                        "(project_name, test_area, server_model, server_ip, testhead_mac_address, mac_address, status) "
                        "VALUES (:project, :area, :model, :ip, :testhead, :pc_mac, 'production')"
                    ),
                    params,
                )
                continue
            conn.execute(
                text(
                    "UPDATE servers SET "
                    "server_ip = COALESCE(NULLIF(server_ip, ''), :ip), "
                    "testhead_mac_address = COALESCE(NULLIF(testhead_mac_address, ''), :testhead), "
                    "mac_address = COALESCE(NULLIF(mac_address, ''), :pc_mac) "
                    "WHERE server_id = :server_id"
                ),
                {**params, "server_id": existing[keysight_id]},
            )


def ensure_direct_project_servers():
    """IC Programming and Flying Probe keep one server list, not FBT Mobo / FBT Agora."""
    inspector = inspect(engine)
    try:
        inspector.get_columns("servers")
    except Exception:
        return
    with engine.begin() as conn:
        conn.execute(
            text(
                "UPDATE servers SET project_name = 'IC Programming', test_area = 'IC_Programming' "
                "WHERE project_name IN ('IC Programming', 'Hi-Lo') "
                "AND test_area IN ('FBT_Mobo', 'FBT_Agora', 'IC_Programming')"
            )
        )
        conn.execute(
            text(
                "UPDATE servers SET test_area = 'Flying_Probe' "
                "WHERE project_name = 'Flying Probe' "
                "AND test_area IN ('FBT_Mobo', 'FBT_Agora')"
            )
        )


def ensure_inventory_family_column():
    """Item family groups related part numbers (all projects)."""
    _add_missing_columns(
        "inventory",
        {
            "item_family": "VARCHAR(100)",
        },
    )


def ensure_ticket_columns():
    """Comment kind on tickets created before handoff and resolution comments."""
    _add_missing_columns(
        "tickets",
        {
            "fixture_id": "INTEGER REFERENCES fixtures(fixture_id)",
            "pm_id": "INTEGER REFERENCES fixture_pm_records(pm_id)",
        },
    )
    _add_missing_columns(
        "ticket_comments",
        {"comment_kind": "VARCHAR(20) NOT NULL DEFAULT 'comment'"},
    )


def backfill_pm_kpi_tickets():
    """Give past completed PMs a closed ticket so KPI includes that work."""
    from .database import SessionLocal
    from .utils.pm_ticket_kpi import backfill_pm_completion_tickets

    db = SessionLocal()
    try:
        backfill_pm_completion_tickets(db)
    except Exception:
        db.rollback()
    finally:
        db.close()


def ensure_pm_fresh_start():
    """Start the 2027 PM clock when no tracking date has been saved yet."""
    from .database import SessionLocal
    from . import models

    db = SessionLocal()
    try:
        row = db.query(models.AppSetting).filter(models.AppSetting.key == "pm_start_date").first()
        current = (row.value or "").strip() if row is not None else ""
        if row is None:
            db.add(models.AppSetting(key="pm_start_date", value="2027-01-01"))
            db.commit()
        elif not current or current < "2027-01-01":
            row.value = "2027-01-01"
            db.commit()
    except Exception:
        db.rollback()
    finally:
        db.close()


def ensure_calibration_columns():
    """Additive columns if the calibration tables were created by an earlier build."""
    _add_missing_columns("calibration_assets", {"description": "VARCHAR(255)"})
    _add_missing_columns("calibration_records", {"certificate_number": "VARCHAR(100)"})


def run_startup_migrations():
    """Create missing tables and columns. Every uvicorn worker imports this module at the same
    time, so they take turns under a Postgres advisory lock instead of racing on CREATE/ALTER."""
    with engine.connect() as lock_conn:
        lock_conn.execute(text("SELECT pg_advisory_lock(:id)"), {"id": MIGRATION_LOCK_ID})
        try:
            Base.metadata.create_all(bind=engine)
            ensure_project_documents_columns()
            ensure_fixture_descriptor_columns()
            repair_truncated_fixture_names()
            ensure_pm_workflow_columns()
            ensure_super_admin_columns()
            ensure_ic_programming()
            ensure_keysight_fixtures()
            ensure_servers_columns()
            ensure_keysight_servers()
            ensure_direct_project_servers()
            ensure_inventory_family_column()
            ensure_calibration_columns()
            ensure_ticket_columns()
            backfill_pm_kpi_tickets()
            ensure_pm_fresh_start()
        finally:
            lock_conn.execute(text("SELECT pg_advisory_unlock(:id)"), {"id": MIGRATION_LOCK_ID})


run_startup_migrations()

# Create uploads directory if it doesn't exist (relative to backend directory)
# Get the backend directory (parent of app directory)
backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
uploads_dir = os.path.join(backend_dir, "uploads", "item_images")
os.makedirs(uploads_dir, exist_ok=True)
os.makedirs(os.path.join(backend_dir, "uploads", "board_test_screenshots"), exist_ok=True)
documents_upload_dir = os.path.join(backend_dir, "uploads", "project_documents")
os.makedirs(documents_upload_dir, exist_ok=True)
os.makedirs(os.path.join(backend_dir, "uploads", "tickets"), exist_ok=True)

# Mount static files directory for serving images
uploads_base_dir = os.path.join(backend_dir, "uploads")
app.mount("/uploads", ProtectedStaticFiles(directory=uploads_base_dir), name="uploads")

# CORS configuration - production ready with environment variable support
# Default allows all origins for development, use CORS_ORIGINS env var for production
cors_origins_env = os.getenv("CORS_ORIGINS", "*")
if cors_origins_env == "*":
    cors_origins = ["*"]
    allow_credentials = False
else:
    cors_origins = [origin.strip() for origin in cors_origins_env.split(",")]
    allow_credentials = True

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include all routers
app.include_router(auth.router)
app.include_router(employees.router)
app.include_router(inventory.router)
app.include_router(transactions.router)
app.include_router(reports.router)
app.include_router(alerts.router)
app.include_router(activity.router)
app.include_router(fixtures.router)
app.include_router(documents.router)
app.include_router(maintenance.router)
app.include_router(pm_workflow.router)
app.include_router(pm_dashboard.router)
app.include_router(pm_report.router)
app.include_router(admin.router)
app.include_router(checklist_admin.router)
app.include_router(notifications.router)
app.include_router(servers.router)
app.include_router(purchase_requisitions.router)
app.include_router(tickets.router)
app.include_router(calibration.router)
app.include_router(app_config.router)

@app.get("/")
def root():
    return {"message": "Inventory Management System API running!"}

@app.on_event("startup")
def startup_event():
    """Start the scheduler when the application starts."""
    start_scheduler()

@app.on_event("shutdown")
def shutdown_event():
    """Stop the scheduler when the application shuts down."""
    stop_scheduler()

# Register shutdown handler
atexit.register(stop_scheduler) 