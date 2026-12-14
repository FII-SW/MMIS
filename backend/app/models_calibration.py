"""Calibration tracking (Keysight systems first; any asset can be added)."""
from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from .database import Base


class CalibrationAsset(Base):
    __tablename__ = "calibration_assets"

    asset_id = Column(Integer, primary_key=True, index=True)
    asset_name = Column(String(150), nullable=False, index=True)
    asset_tag = Column(String(100), nullable=True, index=True)
    serial_number = Column(String(100), nullable=True)
    model = Column(String(100), nullable=True)
    description = Column(String(255), nullable=True)
    manufacturer = Column(String(100), nullable=True)
    project_name = Column(String(100), nullable=True, index=True)
    location = Column(String(150), nullable=True)
    # Calibration cycle in months (default 6).
    interval_months = Column(Integer, nullable=False, default=6, server_default="6")
    active = Column(Boolean, nullable=False, default=True, server_default="true")
    # Original IndySoft identifier, kept for traceability after migration.
    indysoft_id = Column(String(100), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    records = relationship(
        "CalibrationRecord",
        back_populates="asset",
        cascade="all, delete-orphan",
        order_by="CalibrationRecord.calibration_date.desc()",
    )


class CalibrationRecord(Base):
    __tablename__ = "calibration_records"

    record_id = Column(Integer, primary_key=True, index=True)
    asset_id = Column(Integer, ForeignKey("calibration_assets.asset_id"), nullable=False, index=True)
    # When the calibration was actually performed (editable: vendor certificates can arrive days later).
    calibration_date = Column(Date, nullable=False, index=True)
    # When it was entered / the paperwork was received.
    received_date = Column(Date, nullable=True)
    next_due_date = Column(Date, nullable=False, index=True)
    # passed | failed
    result = Column(String(10), nullable=False)
    # internal | vendor
    performed_by = Column(String(10), nullable=False)
    vendor_name = Column(String(150), nullable=True)
    # Vendor certificate number (e.g. WO-01271821) or MMIS/IndySoft cert # for internal records.
    certificate_number = Column(String(100), nullable=True, index=True)
    technician = Column(String(100), nullable=True)
    notes = Column(Text, nullable=True)
    # mmis | indysoft
    source = Column(String(20), nullable=False, default="mmis", server_default="mmis")
    indysoft_ref = Column(String(100), nullable=True, index=True)
    created_by_employee_id = Column(Integer, ForeignKey("employees.employee_id"), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    asset = relationship("CalibrationAsset", back_populates="records")
    files = relationship("CalibrationFile", back_populates="record", cascade="all, delete-orphan")


class CalibrationFile(Base):
    __tablename__ = "calibration_files"

    file_id = Column(Integer, primary_key=True, index=True)
    record_id = Column(Integer, ForeignKey("calibration_records.record_id"), nullable=False, index=True)
    filename = Column(String(255), nullable=False)
    stored_url = Column(String(500), nullable=False)
    # system_txt | certificate | generated_certificate | other
    kind = Column(String(30), nullable=False, default="other", server_default="other")
    uploaded_at = Column(DateTime(timezone=True), server_default=func.now())

    record = relationship("CalibrationRecord", back_populates="files")
