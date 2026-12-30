
# Import necessary SQLAlchemy components for defining database tables and relationships
from datetime import datetime, timezone

from sqlalchemy import BigInteger, Column, Integer, String, Text, ForeignKey, DateTime, CheckConstraint, Date, Boolean
from sqlalchemy.sql import func        # For automatic timestamps (e.g., created_at)


def _utc_now():
    return datetime.now(timezone.utc)
from sqlalchemy.orm import relationship      # For defining relationships between tables
from .database import Base   # Import the Base class from database.py

# EMPLOYEE MODEL
class Employee(Base):
    __tablename__ = "employees"       # Database table name

    employee_id = Column(Integer, primary_key=True, index=True)
    employee_badge_number = Column(String(20), unique=True, nullable=False)
    employee_name = Column(String(100), nullable=False)
    employee_designation = Column(String(50))
    employee_shift = Column(String(20))
    employee_access_level = Column(String(20))
    employee_username = Column(String(50), unique=True, nullable=False)
    employee_password = Column(String(255), nullable=False)
    employee_email = Column(String(255), nullable=True)
    # Deactivated accounts can't log in; their history stays.
    employee_active = Column(Boolean, nullable=False, default=True, server_default="true")
    # Set when a Super Admin creates the account or resets the password; cleared when they change it.
    employee_must_change_password = Column(Boolean, nullable=False, default=False, server_default="false")
    # SHA-256 of a single-use forgot-password token. The raw token is only emailed.
    password_reset_token_hash = Column(String(64), nullable=True, index=True)
    password_reset_expires_at = Column(DateTime(timezone=True), nullable=True)

     # Relationship: one employee → many transactions
    transactions = relationship("Transaction", back_populates="employee")


class PasswordResetToken(Base):
    """One-time link from “Forgot password” emails. Raw token is emailed; only the hash is stored."""

    __tablename__ = "password_reset_tokens"

    token_id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=False, index=True)
    token_hash = Column(String(64), unique=True, nullable=False, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class Fixture(Base):
    __tablename__ = "fixtures"

    fixture_id = Column(Integer, primary_key=True, index=True)
    fixture_name = Column(String(150), nullable=False)
    test_area = Column(String(20), nullable=False)
    project_name = Column(String(100), nullable=False)
    # Naming token after test-area stem, e.g. V3AD / V2Ah / Agora → Bondi Beach_FBT_V3AD_01
    category = Column(String(40), nullable=True)
    asset_tag = Column(String(50), nullable=True)
    fixture_serial_number = Column(String(100), nullable=True)
    manufacturer = Column(String(100), nullable=True)
    production_line = Column(String(50), nullable=True)
    # production | on_hold | development — On Hold is excluded from PM overdue
    lifecycle_status = Column(String(20), nullable=False, default="production", server_default="production")
    # When on_hold: warehouse | pm | n_a
    hold_reason = Column(String(20), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=True)
    # PM paused = fixture out of service (spare, down, sent out); excluded from overdue counts
    pm_paused = Column(Boolean, nullable=False, default=False, server_default="false")
    pm_pause_reason = Column(String(255), nullable=True)
    pm_paused_at = Column(DateTime(timezone=True), nullable=True)
    pm_paused_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    pm_resumed_at = Column(DateTime(timezone=True), nullable=True)
    # Employee a Super Admin assigned to perform this fixture's PMs
    pm_assigned_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True, index=True)
    pm_assigned_at = Column(DateTime(timezone=True), nullable=True)
    pm_assigned_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    # Super Admin override: weekly | biweekly | monthly (null = family default)
    pm_cadence_override = Column(String(20), nullable=True, index=True)

    # Relationship: one fixture → many transactions
    transactions = relationship("Transaction", back_populates="fixture")

class Inventory(Base):
    __tablename__ = "inventory"

    item_id = Column(Integer, primary_key=True, index=True)
    item_name = Column(String(100), nullable=False)
    item_description = Column(Text)
    item_part_number = Column(String(50))
    item_current_quantity = Column(Integer, default=0)
    item_min_count = Column(Integer, default=0)
    item_unit = Column(String(20))
    item_unit_price = Column(String(50), nullable=True)
    item_manufacturer = Column(String(100))
    item_type = Column(String(20))
    # Groups related PNs (e.g. "Black fan") across slight name differences
    item_family = Column(String(100), nullable=True, index=True)
    test_area = Column(String(20))
    project_name = Column(String(100))
    item_life_cycle = Column(Integer, default=0)
    item_image_url = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationship: one inventory item → many transactions
    transactions = relationship("Transaction", back_populates="item")

class Transaction(Base):
    __tablename__ = "transactions"

    transaction_id = Column(Integer, primary_key=True, index=True)
    item_id = Column(Integer, ForeignKey("inventory.item_id"), nullable=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"))
    fixture_id = Column(Integer, ForeignKey("fixtures.fixture_id"))
    quantity_used = Column(Integer, nullable=False)
    transaction_type = Column(String(20))
    remarks = Column(Text)
    test_area = Column(String(20))
    project_name = Column(String(100))
    created_at = Column(DateTime(timezone=True), default=_utc_now, server_default=func.now())
    # Set when the part was taken from stock while recording a PM
    pm_id = Column(Integer, ForeignKey("fixture_pm_records.pm_id"), nullable=True, index=True)

    # Define relationships to other tables
    employee = relationship("Employee", back_populates="transactions") # Many-to-one with Employee
    fixture = relationship("Fixture", back_populates="transactions") # Many-to-one with Fixture
    item = relationship("Inventory", back_populates="transactions") # Many-to-one with Inventory


class Report(Base):
    __tablename__ = "reports"

    report_id = Column(Integer, primary_key=True, index=True)
    week_start_date = Column(Date)
    week_end_date = Column(Date)
    item_id = Column(Integer, ForeignKey("inventory.item_id"))
    item_name = Column(String(100))
    item_description = Column(Text)
    quantity_used = Column(Integer)
    current_quantity = Column(Integer)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class FixturePMRecord(Base):
    __tablename__ = "fixture_pm_records"

    pm_id = Column(Integer, primary_key=True, index=True)
    fixture_id = Column(Integer, ForeignKey("fixtures.fixture_id"), nullable=False, index=True)
    pm_type = Column(String(20), nullable=False, index=True)
    overall_result = Column(String(20), nullable=False)
    # JSON list of {item_id, section, task, result}; stores the checklist as performed
    checklist_results = Column(Text, nullable=False)
    notes = Column(Text, nullable=True)
    parts_replaced = Column(Text, nullable=True)
    indysoft_recorded = Column(Boolean, nullable=False, default=False)
    # Required on checklists with details (FBT weekly / biweekly); NULL on older records and other checklists
    maintenance_type = Column(String(20), nullable=True)  # preventive | corrective
    activation_counter = Column(BigInteger, nullable=True)
    commodity_replacement = Column(Text, nullable=True)  # condition and location, or "None"
    downtime_minutes = Column(Integer, nullable=True)
    # Board validation after PM — required before release back to production
    board_serial_number = Column(String(100), nullable=True)
    board_gpn = Column(String(100), nullable=True)
    board_test_status = Column(String(20), nullable=True)  # pass | fail
    board_test_screenshot_url = Column(String(500), nullable=True)
    project_name = Column(String(100))
    test_area = Column(String(20))
    performed_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    performed_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    # Voided records stay for audit but no longer count toward PM status
    voided = Column(Boolean, nullable=False, default=False, server_default="false")
    voided_at = Column(DateTime(timezone=True), nullable=True)
    voided_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    void_reason = Column(Text, nullable=True)
    edited_at = Column(DateTime(timezone=True), nullable=True)
    edited_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)


class PMRecordAudit(Base):
    __tablename__ = "pm_record_audit"

    audit_id = Column(Integer, primary_key=True, index=True)
    pm_id = Column(Integer, ForeignKey("fixture_pm_records.pm_id"), nullable=False, index=True)
    action = Column(String(20), nullable=False)  # edit | void
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    # JSON: {"reason": ...} for void, {"changes": {field: {"from": ..., "to": ...}}} for edit
    details = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class PMIssue(Base):
    """A failed PM task that stays open until it is fixed or passes in a later PM."""

    __tablename__ = "pm_issues"

    issue_id = Column(Integer, primary_key=True, index=True)
    pm_id = Column(Integer, ForeignKey("fixture_pm_records.pm_id"), nullable=False, index=True)
    fixture_id = Column(Integer, ForeignKey("fixtures.fixture_id"), nullable=False, index=True)
    pm_type = Column(String(20), nullable=False)
    item_id = Column(String(50), nullable=False)
    task = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="open", server_default="open", index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    resolved_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    resolution_note = Column(Text, nullable=True)


class AuditLog(Base):
    """Who changed what: admin actions across inventory, fixtures, PM, documents, users and settings."""

    __tablename__ = "audit_log"

    audit_id = Column(Integer, primary_key=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True, index=True)
    action = Column(String(40), nullable=False, index=True)
    entity_type = Column(String(30), nullable=False, index=True)
    entity_id = Column(String(50), nullable=True)
    summary = Column(Text, nullable=False)
    # JSON with extra detail (changed fields, quantities, reasons)
    details = Column(Text, nullable=True)


class UserNotification(Base):
    """In-app message for one employee (e.g. fixtures assigned to them for PM)."""

    __tablename__ = "user_notifications"

    notification_id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=False, index=True)
    kind = Column(String(30), nullable=False)
    title = Column(String(200), nullable=False)
    message = Column(Text, nullable=False)
    # Page to open from the notification, e.g. /dashboard/maintenance/dashboard?tab=mine
    link = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)
    read_at = Column(DateTime(timezone=True), nullable=True)


class JobRun(Base):
    """Last period a scheduled job ran, so it runs once even with several server workers."""

    __tablename__ = "job_runs"

    job_id = Column(String(50), primary_key=True)
    period = Column(String(20), nullable=False)
    ran_at = Column(DateTime(timezone=True), server_default=func.now())


class PMOverdueAlert(Base):
    """One row per (fixture, PM type, due date) already reported as overdue, so alerts aren't repeated daily."""

    __tablename__ = "pm_overdue_alerts"

    alert_id = Column(Integer, primary_key=True, index=True)
    fixture_id = Column(Integer, ForeignKey("fixtures.fixture_id", ondelete="CASCADE"), nullable=False, index=True)
    pm_type = Column(String(20), nullable=False)
    due_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class PMChecklistTemplate(Base):
    """Super Admin replacement for a built-in PM checklist. Missing row = use the code default."""

    __tablename__ = "pm_checklist_templates"

    family = Column(String(20), primary_key=True)
    pm_type = Column(String(20), primary_key=True)
    body = Column(Text, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    updated_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)


class PMProjectChecklist(Base):
    """PM task list for one project and test area. Every fixture in that pair uses it."""

    __tablename__ = "pm_project_checklists"

    project_name = Column(String(100), primary_key=True)
    test_area = Column(String(20), primary_key=True)
    pm_type = Column(String(20), primary_key=True)
    body = Column(Text, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    updated_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)


class AppSetting(Base):
    """System settings a Super Admin can change from the app."""

    __tablename__ = "app_settings"

    key = Column(String(50), primary_key=True)
    value = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    updated_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)


class Server(Base):
    """Rack/server assets, tracked per project."""
    __tablename__ = "servers"

    server_id = Column(Integer, primary_key=True, index=True)
    project_name = Column(String(100), nullable=False, index=True)
    test_area = Column(String(20), nullable=False, index=True)  # FBT_Mobo | FBT_Agora | Keysight | IC_Programming | Flying_Probe
    server_model = Column(String(100), nullable=False)
    serial_number = Column(String(100), nullable=True)
    mac_address = Column(String(50), nullable=True)
    # Keysight servers: MAC of the testhead. PC MAC stays in mac_address.
    testhead_mac_address = Column(String(50), nullable=True)
    os_type = Column(String(50), nullable=True)
    os_version = Column(String(50), nullable=True)
    line = Column(String(50), nullable=True)
    cpu = Column(String(100), nullable=True)
    memory = Column(String(100), nullable=True)
    storage = Column(String(100), nullable=True)
    # production | on_hold | development
    status = Column(String(20), nullable=False, default="production", server_default="production")
    server_ip = Column(String(50), nullable=True)
    zpe_switch = Column(String(100), nullable=True)
    network_switch = Column(String(100), nullable=True)
    arista_switch = Column(String(100), nullable=True)
    ups = Column(String(100), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    updated_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)


class ProjectDocument(Base):
    __tablename__ = "project_documents"

    document_id = Column(Integer, primary_key=True, index=True)
    document_scope = Column(String(20), nullable=False, default="project", index=True)
    project_name = Column(String(100), nullable=True, index=True)
    test_area = Column(String(50), nullable=True)
    original_filename = Column(String(255), nullable=False)
    stored_filename = Column(String(255), nullable=False, unique=True)
    file_type = Column(String(20), nullable=False)
    content_type = Column(String(100), nullable=True)
    file_size = Column(Integer, nullable=False, default=0)
    file_url = Column(String(500), nullable=False)
    remarks = Column(Text, nullable=True)
    is_pinned = Column(Boolean, nullable=False, default=False)
    pinned_at = Column(DateTime(timezone=True), nullable=True)
    uploaded_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class PurchaseRequisition(Base):
    """Purchase requisition (PR) raised against a low-stock inventory item."""

    __tablename__ = "purchase_requisitions"

    pr_id = Column(Integer, primary_key=True, index=True)
    item_id = Column(Integer, ForeignKey("inventory.item_id"), nullable=False, index=True)
    pr_number = Column(String(100), nullable=True, index=True)
    quantity_requested = Column(Integer, nullable=False)
    details = Column(Text, nullable=True)
    vendor = Column(String(150), nullable=True)
    # open | ordered | received | cancelled
    status = Column(String(20), nullable=False, default="open", server_default="open", index=True)
    raised_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Ticket(Base):
    """Floor ticket: a bug, task, or request that can be assigned and scored."""

    __tablename__ = "tickets"

    ticket_id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    # bug | task | request | pm | inventory | other
    ticket_type = Column(String(20), nullable=False, default="task", server_default="task", index=True)
    # low | medium | high | critical
    priority = Column(String(20), nullable=False, default="medium", server_default="medium", index=True)
    # open | in_progress | resolved | closed | cancelled
    status = Column(String(20), nullable=False, default="open", server_default="open", index=True)
    project_name = Column(String(100), nullable=True, index=True)
    test_area = Column(String(50), nullable=True)
    fixture_id = Column(Integer, ForeignKey("fixtures.fixture_id"), nullable=True, index=True)
    # Set when this ticket was created from a completed PM, so KPI can count that work.
    pm_id = Column(Integer, ForeignKey("fixture_pm_records.pm_id"), nullable=True, unique=True, index=True)
    opened_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=False, index=True)
    assigned_to_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True, index=True)
    due_at = Column(DateTime(timezone=True), nullable=True)
    resolution_note = Column(Text, nullable=True)
    resolved_at = Column(DateTime(timezone=True), nullable=True)
    resolved_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    closed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class TicketComment(Base):
    __tablename__ = "ticket_comments"

    comment_id = Column(Integer, primary_key=True, index=True)
    ticket_id = Column(Integer, ForeignKey("tickets.ticket_id"), nullable=False, index=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=False, index=True)
    body = Column(Text, nullable=False)
    # comment | resolution | handoff | reopen
    comment_kind = Column(String(20), nullable=False, default="comment", server_default="comment")
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class TicketEvent(Base):
    """One step in a ticket's history: opened, handed off, started, resolved, closed, reopened."""

    __tablename__ = "ticket_events"

    event_id = Column(Integer, primary_key=True, index=True)
    ticket_id = Column(Integer, ForeignKey("tickets.ticket_id"), nullable=False, index=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True, index=True)
    kind = Column(String(30), nullable=False, index=True)
    message = Column(String(500), nullable=False)
    from_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    to_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class TicketPointEvent(Base):
    """Points awarded or taken back when a ticket is resolved or reopened."""

    __tablename__ = "ticket_point_events"

    event_id = Column(Integer, primary_key=True, index=True)
    ticket_id = Column(Integer, ForeignKey("tickets.ticket_id"), nullable=False, index=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=False, index=True)
    points = Column(Integer, nullable=False)
    reason = Column(String(200), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False, index=True)


class TicketFile(Base):
    """Proof attached to a ticket: screenshot, photo, PDF, or log."""

    __tablename__ = "ticket_files"

    file_id = Column(Integer, primary_key=True, index=True)
    ticket_id = Column(Integer, ForeignKey("tickets.ticket_id"), nullable=False, index=True)
    employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    filename = Column(String(255), nullable=False)
    stored_name = Column(String(255), nullable=False, unique=True)
    content_type = Column(String(100), nullable=True)
    file_size = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
