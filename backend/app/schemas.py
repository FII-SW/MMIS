# backend/app/schemas.py
from pydantic import BaseModel, validator, Field   # Base class for creating Pydantic data validation models
from datetime import datetime, date
from typing import Optional, Union  # Allows defining optional (nullable) fields
from decimal import Decimal

# ===== Employee =====
# Schema for creating a new employee (used for POST requests)
class EmployeeCreate(BaseModel):
    employee_badge_number: str
    employee_name: str
    employee_designation: Optional[str]
    employee_shift: Optional[str]
    employee_access_level: str
    employee_username: str
    employee_password: str
    employee_email: Optional[str] = None

# Schema for returning employee data to the client (response model)
class EmployeeOut(BaseModel):
    employee_id: int
    employee_name: str
    employee_access_level: str
    employee_badge_number: Optional[str] = None
    employee_designation: Optional[str] = None
    employee_shift: Optional[str] = None
    employee_username: Optional[str] = None
    employee_email: Optional[str] = None
    class Config:
        from_attributes = True
#-----------------------------------------------------------------------------------------------------------------------------------------
# ===== Inventory =====
class InventoryBase(BaseModel):
    item_name: str
    item_description: Optional[str]
    item_part_number: Optional[str]
    item_current_quantity: int
    item_min_count: int
    item_unit: Optional[str]
    item_unit_price: Optional[Union[str, Decimal, float]] = None
    item_manufacturer: Optional[str]
    item_type: Optional[str]
    item_family: Optional[str] = None
    test_area: Optional[str]
    project_name: Optional[str]
    item_life_cycle: Optional[int]
    item_image_url: Optional[str] = None

    @validator('item_unit_price', pre=True)
    def convert_decimal_to_string(cls, v):
        if v is None:
            return None
        if isinstance(v, Decimal):
            return str(v)
        if isinstance(v, (int, float)):
            return str(v)
        return v


class RequestCreate(BaseModel):
    item_id: int
    employee_id: int
    fixture_id: Optional[int] = None
    quantity: int = Field(gt=0)
    remarks: Optional[str] = Field(default=None, max_length=500)

# Schema for returning full inventory details to the client
class InventoryOut(InventoryBase):
    item_id: int
    created_at: datetime
    class Config:
        from_attributes = True
    
#-----------------------------------------------------------------------------------------------------------------------------------------------------
# ===== Transaction =====
# Base schema for creating or updating a transaction
class TransactionBase(BaseModel):
    item_id: int
    employee_id: int
    fixture_id: Optional[int] = None  # Optional for projects that don't require fixtures
    quantity_used: int = Field(gt=0)
    transaction_type: str
    remarks: Optional[str] = None
    test_area: Optional[str] = None
    project_name: Optional[str] = None

# Schema for returning transaction details (includes DB-generated fields)
class TransactionOut(BaseModel):
    transaction_id: int
    item_id: int
    fixture_id: Optional[int] = None  # Optional for projects that don't require fixtures
    employee_id: int
    transaction_type: str
    quantity_used: int
    created_at: datetime
    remarks: Optional[str] = None

    item_name: Optional[str] = None
    item_part_number: Optional[str] = None
    item_description: Optional[str] = None
    item_manufacturer: Optional[str] = None
    item_unit_price: Optional[str] = None
    item_image_url: Optional[str] = None
    test_area: Optional[str] = None
    project_name: Optional[str] = None

    fixture_name: Optional[str] = None
    employee_name: Optional[str] = None
    remaining_quantity: Optional[int] = None  # For request transactions: quantity that can still be returned
    class Config:
        from_attributes = True
#-----------------------------------------------------------------------------------------------------------------------------------------
# ===== Report =====
# Schema for returning report data
class ReportOut(BaseModel):
    report_id: int
    item_id: int
    item_name: str
    quantity_used: int
    current_quantity: int
    created_at: datetime
    class Config:
        from_attributes = True  # Enables ORM model conversion
#------------------------------------------------------------------------------------------------------------------------------------------
# ===== Fixture =====
# Schema for reporting fixture data
class FixtureBase(BaseModel):
    fixture_name: str
    test_area: str
    project_name: str
    category: Optional[str] = None
    asset_tag: Optional[str] = ""
    fixture_serial_number: Optional[str] = ""
    manufacturer: Optional[str] = None
    production_line: Optional[str] = None
    lifecycle_status: Optional[str] = "production"
    hold_reason: Optional[str] = None

class FixtureDescriptorsUpdate(BaseModel):
    manufacturer: Optional[str] = Field(default=None, max_length=100)
    production_line: Optional[str] = Field(default=None, max_length=50)
    asset_tag: Optional[str] = Field(default=None, max_length=50)
    fixture_serial_number: Optional[str] = Field(default=None, max_length=100)
    category: Optional[str] = Field(default=None, max_length=40)
    fixture_name: Optional[str] = Field(default=None, max_length=150)
    lifecycle_status: Optional[str] = Field(default=None, max_length=20)
    hold_reason: Optional[str] = Field(default=None, max_length=20)

class FixtureDescriptorsBulkItem(FixtureDescriptorsUpdate):
    fixture_id: int

class FixtureDescriptorsBulkUpdate(BaseModel):
    updates: list[FixtureDescriptorsBulkItem]

class FixtureOut(FixtureBase):
    fixture_id: int
    class Config:
        from_attributes = True


# ===== Project Documents =====
class ProjectDocumentUpdate(BaseModel):
    document_scope: Optional[str] = None
    project_name: Optional[str] = None
    test_area: Optional[str] = None
    remarks: Optional[str] = None


class ProjectDocumentOut(BaseModel):
    document_id: int
    document_scope: str
    project_name: Optional[str] = None
    test_area: Optional[str] = None
    original_filename: str
    stored_filename: str
    file_type: str
    content_type: Optional[str] = None
    file_size: int
    file_url: str
    remarks: Optional[str] = None
    is_pinned: bool = False
    pinned_at: Optional[datetime] = None
    uploaded_by_employee_id: Optional[int] = None
    uploaded_by_name: Optional[str] = None
    created_at: datetime

    class Config:
        from_attributes = True


class ProjectDocumentPinUpdate(BaseModel):
    is_pinned: bool


# ===== Servers (FBT rack assets) =====
SERVER_TEST_AREAS = ("FBT_Mobo", "FBT_Agora", "Keysight", "IC_Programming", "Flying_Probe")
SERVER_STATUSES = ("production", "on_hold", "development")


def _normalize_server_status(value):
    from .utils.fixture_lifecycle import normalize_lifecycle_status

    return normalize_lifecycle_status(value)


class ServerBase(BaseModel):
    project_name: str = Field(..., min_length=1, max_length=100)
    test_area: str = Field(..., min_length=1, max_length=20)
    server_model: str = Field(..., min_length=1, max_length=100)
    serial_number: Optional[str] = Field(default=None, max_length=100)
    mac_address: Optional[str] = Field(default=None, max_length=50)
    testhead_mac_address: Optional[str] = Field(default=None, max_length=50)
    os_type: Optional[str] = Field(default=None, max_length=50)
    os_version: Optional[str] = Field(default=None, max_length=50)
    line: Optional[str] = Field(default=None, max_length=50)
    cpu: Optional[str] = Field(default=None, max_length=100)
    memory: Optional[str] = Field(default=None, max_length=100)
    storage: Optional[str] = Field(default=None, max_length=100)
    status: str = Field(default="production", max_length=20)
    server_ip: Optional[str] = Field(default=None, max_length=50)
    zpe_switch: Optional[str] = Field(default=None, max_length=100)
    network_switch: Optional[str] = Field(default=None, max_length=100)
    arista_switch: Optional[str] = Field(default=None, max_length=100)
    ups: Optional[str] = Field(default=None, max_length=100)
    notes: Optional[str] = None

    @validator("test_area")
    def validate_test_area(cls, value):
        area = (value or "").strip()
        if area not in SERVER_TEST_AREAS:
            raise ValueError(f"test_area must be one of {', '.join(SERVER_TEST_AREAS)}")
        return area

    @validator("status", pre=True, always=True)
    def validate_status(cls, value):
        return _normalize_server_status(value)

    @validator("project_name", "server_model")
    def strip_required(cls, value):
        text = (value or "").strip()
        if not text:
            raise ValueError("This field is required")
        return text

    @validator(
        "serial_number",
        "mac_address",
        "testhead_mac_address",
        "os_type",
        "os_version",
        "line",
        "cpu",
        "memory",
        "storage",
        "server_ip",
        "zpe_switch",
        "network_switch",
        "arista_switch",
        "ups",
        "notes",
        pre=True,
        always=True,
    )
    def blank_to_none(cls, value):
        if value is None:
            return None
        text = str(value).strip()
        return text or None


class ServerCreate(ServerBase):
    pass


class ServerUpdate(BaseModel):
    project_name: Optional[str] = Field(default=None, max_length=100)
    test_area: Optional[str] = Field(default=None, max_length=20)
    server_model: Optional[str] = Field(default=None, max_length=100)
    serial_number: Optional[str] = Field(default=None, max_length=100)
    mac_address: Optional[str] = Field(default=None, max_length=50)
    testhead_mac_address: Optional[str] = Field(default=None, max_length=50)
    os_type: Optional[str] = Field(default=None, max_length=50)
    os_version: Optional[str] = Field(default=None, max_length=50)
    line: Optional[str] = Field(default=None, max_length=50)
    cpu: Optional[str] = Field(default=None, max_length=100)
    memory: Optional[str] = Field(default=None, max_length=100)
    storage: Optional[str] = Field(default=None, max_length=100)
    status: Optional[str] = Field(default=None, max_length=20)
    server_ip: Optional[str] = Field(default=None, max_length=50)
    zpe_switch: Optional[str] = Field(default=None, max_length=100)
    network_switch: Optional[str] = Field(default=None, max_length=100)
    arista_switch: Optional[str] = Field(default=None, max_length=100)
    ups: Optional[str] = Field(default=None, max_length=100)
    notes: Optional[str] = None

    @validator("test_area")
    def validate_test_area(cls, value):
        if value is None:
            return value
        area = value.strip()
        if area not in SERVER_TEST_AREAS:
            raise ValueError(f"test_area must be one of {', '.join(SERVER_TEST_AREAS)}")
        return area

    @validator("status", pre=True)
    def validate_status(cls, value):
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        return _normalize_server_status(value)

    @validator(
        "project_name",
        "server_model",
        "serial_number",
        "mac_address",
        "testhead_mac_address",
        "os_type",
        "os_version",
        "line",
        "cpu",
        "memory",
        "storage",
        "server_ip",
        "zpe_switch",
        "network_switch",
        "arista_switch",
        "ups",
        "notes",
        pre=True,
    )
    def strip_optional(cls, value):
        if value is None:
            return None
        text = str(value).strip()
        return text or None


class ServerOut(ServerBase):
    server_id: int
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    updated_by_employee_id: Optional[int] = None

    class Config:
        from_attributes = True


PR_STATUSES = ("open", "ordered", "received", "cancelled")


class PurchaseRequisitionCreate(BaseModel):
    item_id: int
    pr_number: Optional[str] = Field(default=None, max_length=100)
    quantity_requested: int = Field(..., gt=0)
    details: Optional[str] = None
    vendor: Optional[str] = Field(default=None, max_length=150)
    status: str = Field(default="open", max_length=20)

    @validator("pr_number", "vendor", "details", pre=True, always=True)
    def blank_to_none(cls, value):
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @validator("status", pre=True, always=True)
    def validate_status(cls, value):
        text = (value or "open").strip().lower().replace(" ", "_")
        if text not in PR_STATUSES:
            raise ValueError(f"status must be one of {', '.join(PR_STATUSES)}")
        return text


class PurchaseRequisitionUpdate(BaseModel):
    pr_number: Optional[str] = Field(default=None, max_length=100)
    quantity_requested: Optional[int] = Field(default=None, gt=0)
    details: Optional[str] = None
    vendor: Optional[str] = Field(default=None, max_length=150)
    status: Optional[str] = Field(default=None, max_length=20)

    @validator("pr_number", "vendor", "details", pre=True)
    def blank_to_none(cls, value):
        if value is None:
            return None
        text = str(value).strip()
        return text or None

    @validator("status", pre=True)
    def validate_status(cls, value):
        if value is None or (isinstance(value, str) and not value.strip()):
            return None
        text = str(value).strip().lower().replace(" ", "_")
        if text not in PR_STATUSES:
            raise ValueError(f"status must be one of {', '.join(PR_STATUSES)}")
        return text


class PurchaseRequisitionOut(BaseModel):
    pr_id: int
    item_id: int
    pr_number: Optional[str] = None
    quantity_requested: int
    details: Optional[str] = None
    vendor: Optional[str] = None
    status: str
    raised_by_employee_id: Optional[int] = None
    raised_by_name: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
    item_name: Optional[str] = None
    item_part_number: Optional[str] = None
    project_name: Optional[str] = None
    test_area: Optional[str] = None

    class Config:
        from_attributes = True
