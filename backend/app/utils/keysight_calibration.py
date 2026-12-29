"""Match Keysight fixtures to calibration assets and create any that are missing.

Keysight_3070_01, KEYSIGHT 3070 1, and Keysight-3070-01 are the same system.
Keysight 30 is not Keysight 31. A shared line tag must not pick another system.
"""
import re

from sqlalchemy import func, or_

from ..models import Fixture
from ..models_calibration import CalibrationAsset


def norm_asset_key(value) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^A-Z0-9]+", " ", str(value or "").upper())).strip()


def trailing_number(value) -> str:
    match = re.search(r"(\d+)\s*$", norm_asset_key(value))
    return str(int(match.group(1))) if match else ""


def name_stem(value) -> str:
    return re.sub(r"\s*\d+\s*$", "", norm_asset_key(value)).strip()


def calibration_names_match(left, right) -> bool:
    a = norm_asset_key(left)
    b = norm_asset_key(right)
    if not a or not b:
        return False
    if a == b:
        return True
    a_num = trailing_number(a)
    b_num = trailing_number(b)
    if not a_num or not b_num or a_num != b_num:
        return False
    return name_stem(a) == name_stem(b)


def numbers_disagree(fixture_name, asset_name) -> bool:
    fixture_num = trailing_number(fixture_name)
    asset_num = trailing_number(asset_name)
    return bool(fixture_num and asset_num and fixture_num != asset_num)


def is_keysight_fixture(fixture) -> bool:
    project = str(getattr(fixture, "project_name", "") or "").strip().lower()
    area = str(getattr(fixture, "test_area", "") or "").strip().lower()
    name = str(getattr(fixture, "fixture_name", "") or "").strip().lower()
    return project == "keysight" or area == "3070" or name.startswith("keysight_")


def _unique(items):
    return items[0] if len(items) == 1 else None


def match_calibration_asset(fixture, assets) -> CalibrationAsset | None:
    name = getattr(fixture, "fixture_name", None) or getattr(fixture, "asset_name", None)
    by_name = _unique([asset for asset in assets if calibration_names_match(name, asset.asset_name)])
    if by_name:
        return by_name

    serial = str(getattr(fixture, "fixture_serial_number", None) or getattr(fixture, "serial_number", None) or "").strip().lower()
    if serial:
        by_serial = _unique(
            [
                asset
                for asset in assets
                if str(asset.serial_number or "").strip().lower() == serial and not numbers_disagree(name, asset.asset_name)
            ]
        )
        if by_serial:
            return by_serial
    return None


def find_asset_for_import(db_assets, name, serial=None, tag=None):
    """Find an existing asset for an import row without using a shared line tag."""
    by_name = _unique([asset for asset in db_assets if calibration_names_match(name, asset.asset_name)])
    if by_name:
        return by_name
    serial_key = str(serial or "").strip().lower()
    if serial_key:
        by_serial = _unique(
            [
                asset
                for asset in db_assets
                if str(asset.serial_number or "").strip().lower() == serial_key
                and not numbers_disagree(name, asset.asset_name)
            ]
        )
        if by_serial:
            return by_serial
    tag_key = str(tag or "").strip().lower()
    if tag_key:
        tagged = [asset for asset in db_assets if str(asset.asset_tag or "").strip().lower() == tag_key]
        if len(tagged) == 1 and calibration_names_match(name, tagged[0].asset_name):
            return tagged[0]
    return None


def keysight_fixtures(db):
    return (
        db.query(Fixture)
        .filter(
            or_(
                func.lower(Fixture.project_name) == "keysight",
                func.lower(Fixture.test_area) == "3070",
                func.lower(Fixture.fixture_name).like("keysight_%"),
            )
        )
        .all()
    )


def sync_keysight_calibration_assets(db) -> int:
    """Create a calibration asset for every Keysight fixture that does not have one yet."""
    assets = db.query(CalibrationAsset).all()
    created = 0
    changed = False
    for fixture in keysight_fixtures(db):
        match = match_calibration_asset(fixture, assets)
        if match:
            if not match.serial_number and fixture.fixture_serial_number:
                match.serial_number = fixture.fixture_serial_number
                changed = True
            if not match.asset_tag and fixture.asset_tag:
                match.asset_tag = fixture.asset_tag
                changed = True
            if not match.location and fixture.production_line:
                match.location = fixture.production_line
                changed = True
            if not match.project_name:
                match.project_name = "Keysight"
                changed = True
            continue
        asset = CalibrationAsset(
            asset_name=fixture.fixture_name,
            asset_tag=fixture.asset_tag,
            serial_number=fixture.fixture_serial_number,
            manufacturer=fixture.manufacturer or "Keysight",
            project_name="Keysight",
            description="Keysight 3070",
            location=fixture.production_line,
            interval_months=6,
            active=True,
        )
        db.add(asset)
        db.flush()
        assets.append(asset)
        created += 1
        changed = True
    if changed:
        db.commit()
    return created
