"""Preventive maintenance checklists per test area family (FBT, ICT, BSI).

The lists below are the built-in defaults. A Super Admin can replace one from the
Checklists tab; that copy is stored on pm_checklist_templates and used here.
A project can then save its own list for one test area, for example Bondi Beach
FBT_Mobo. Every fixture in that project and test area uses the saved list.
"""
import json
import re
from copy import deepcopy
from uuid import uuid4

PM_TYPES = ("weekly", "biweekly", "monthly", "quarterly")
CUSTOM_PM_TYPE = "custom"
PM_INTERVAL_DAYS = {"weekly": 7, "biweekly": 14, "monthly": 30, "quarterly": 90}
# A PM counts as "due soon" once it is within this many days of its due date (see pm_schedule:
# due dates fall on the last day of a work week / month / quarter, so 7 = "due this week").
PM_DUE_SOON_DAYS = {"weekly": 7, "biweekly": 7, "monthly": 7, "quarterly": 14}
# A second record of the same PM type inside this window needs explicit confirmation.
PM_DUPLICATE_WINDOW_HOURS = 12
PM_TYPE_LABELS = {
    "weekly": "Weekly PM",
    "biweekly": "Biweekly PM",
    "monthly": "Monthly PM",
    "quarterly": "Quarterly PM",
    "custom": "Customized PM",
}
# Recording the key PM type also completes the listed types
# (FBT biweekly includes every weekly task; BSI monthly includes weekly and biweekly).
PM_COVERS = {
    "biweekly": ("weekly",),
    "monthly": ("weekly", "biweekly"),
}
RESULT_VALUES = ("passed", "failed", "na")
PM_DIVISION = "SMC TEST ENG"

# Asked on checklists with "details": True. Labels are shared by the form, PDF and exports.
MAINTENANCE_TYPES = {"preventive": "Preventive", "corrective": "Corrective"}
MAX_ACTIVATION_COUNTER = 10**12
MAX_DOWNTIME_MINUTES = 7 * 24 * 60

INDYSOFT_NOTE = (
    "Every replacement, performed activity, and PM must be registered in the asset system "
    "and reported at the end of PMs."
)

_FBT_REQUIRED_SECTION = "Required every week"
_FBT_REQUIRED = [
    ("tim_pad", "Validate TIM PAD presence and good condition"),
    ("liquid_cooler", "Validate level of liquid cooler"),
    ("commodities", "Inspect for commodities missing or damaged"),
]

_FBT_WEEKLY = [
    ("inspect_fixture", "Inspect fixture and commodities for damaged or missing parts"),
    ("dimm_interposer", "Clean and inspect for damaged DIMM interposer"),
    ("pcie_granite_interposer", "Clean and inspect for damaged PCIe & Granite interposer"),
    ("agora_interposer", "Clean and inspect for damaged Agora interposer"),
    ("sata_interposer", "Clean and inspect for damaged SATA interposer"),
    ("plate_vacuum", "Inspect and clean plate with vacuum"),
    ("clean_top", "Clean top of fixture"),
]

_FBT_BIWEEKLY = [
    ("inspect_mechanical", "Inspect fixture, commodities, screws and mechanical parts for damaged or missing parts"),
    ("power_off_air_clean", "Power off fixture, clean with air and validate connections inside top of fixture"),
    ("fan_propellers", "Clean all fan propellers with air"),
    ("bottom_air_clean", "Clean inside bottom of fixture with air and inspect for missing or damaged commodities, mechanical parts, and screws"),
    ("dimm_block", "Remove and clean DIMM block, inspect for damaged DIMM card and interposer"),
    ("pcie_interposer", "Clean PCIe interposer and inspect for damage"),
    ("agora_interposer", "Clean and inspect for damaged Agora interposer"),
    ("sata_interposer", "Clean and inspect for damaged SATA interposer"),
    ("test_probes", "Clean all test probes and inspect for damage"),
    ("clamping_pins", "Clean all clamping pins and inspect for damage"),
    ("power_supply_connection", "Validate power supply connection inside bottom of fixture"),
    ("air_liquid_connections", "Validate air pressure connections and liquid cooler connections"),
    ("plate_vacuum", "Inspect and clean plate with vacuum"),
    ("clean_top", "Clean top of fixture"),
]

# Keysight i3070 system (project Keysight / test area 3070) — DOC-001523
_KEYSIGHT_MONTHLY = [
    ("fans_filters", "10.1.1 Clean fans and filters"),
    ("testhead_inside", "10.1.2 Clean inside of the testhead"),
    ("air_pressure", "10.1.3 Check air pressure"),
    ("system_vacuum", "10.1.4 System cleaning and vacuuming"),
    ("estop", "10.1.5 Check E-stop operation"),
    ("wiring_communication", "10.1.6 Check wiring and communication"),
    ("full_diagnostic", "10.1.7 Run full diagnostic"),
    ("autoadjust", "10.1.8 Run AutoAdjust"),
    ("verification_test", "10.1.9 Run verification test"),
    ("replaced_parts_report", "10.1.10 Send report of replaced parts"),
    ("calibration_label", "10.1.11 Calibration label"),
]

# GL6 ICT fixtures (ICT_Mobo / ICT_Agora) for board projects — not Keysight / IC / Flying Probe
_ICT_FIXTURE_MONTHLY = [
    ("cover_cleaning", "10.3.1 Cover Cleaning and not damage"),
    ("tooling_pins", "10.3.2 Check the tooling pins that are not bent"),
    ("fixture_gasket", "10.3.3 Check Fixture Gasket top and bottom"),
    ("work_instruction", "10.3.4 Check that Work Instruction present"),
    ("air_pressure_filter", "10.3.5 Check air pressure filter not leaks"),
    ("actuation_counter", "10.3.6 Check actuation counter works properly"),
    ("thermal_part", "10.3.7 Check thermal part no damage"),
    ("cylinders", "10.3.8 Check cylinders not leaks"),
    ("lubricate_pins", "10.3.9 Lubricate alignment guide pins"),
    ("transfer_cables", "10.3.10 Check transfer cables and communications"),
    ("push_fingers", "10.3.11 Check push fingers and not loose screws"),
    ("switches_status", "10.3.12 Verify switches status"),
    ("verification_test", "10.3.13 Run verification test"),
    ("replaced_parts_report", "10.3.14 Send Reports of replaced parts"),
    ("pc_screen", "10.3.15 Check PC Screen not damage"),
]

_ICT_NOTE = (
    "Repair, replace and make adjustments as required. List any comments below. "
    "Order and list any replacement parts needed."
)

# GL6 ICT fixture PM is for board projects only (Astoria, Bondi Beach, …).
ICT_FIXTURE_EXCLUDED_PROJECTS = frozenset(
    {
        "IC Programming",
        "Hi-Lo",
        "Keysight",
        "Flying Probe",
    }
)

# Same task list for BSI weekly, biweekly, and monthly (schedule differs; tasks do not).
_BSI_SECTION = "BSI Preventive Maintenance"
_BSI_TASKS = [
    (
        "safety_esd",
        "Safety and ESD Check: Power off the fixture, disconnect all power cables, "
        "and wear appropriate ESD protection gloves before maintenance.",
    ),
    (
        "visual_inspection",
        "Fixture Visual Inspection: Check screws, bolts, and mounting hardware for damage or missing parts, "
        "especially on the Carrier Plate, DIMM, and PCIe modules. Tighten any loose screws.",
    ),
    (
        "fixture_cleaning",
        "Fixture Cleaning: Remove dust, debris, and foreign materials using approved ESD-safe brushes, "
        "wipes, or a vacuum, especially on the Carrier Plate.",
    ),
    (
        "fan_airflow",
        "Fan and Airflow Cleaning: Check fans for dust buildup or blockages and clean them to ensure proper airflow.",
    ),
    (
        "interposer_inspection",
        "Interposer Inspection: Inspect DIMM, PCIe/DCSCM, and M.2 interposers on Bondi/Athena BSI, "
        "and Gen-Z, CEM, and CDFP interposers on Zebra BSI for contamination, wear and tear, damage, "
        "and proper seating. If interposers are worn out, replace them. Interposers must be cleaned with WD-40 contact cleaner.",
    ),
    (
        "test_probe",
        "Test Probe Inspection: Check test probes for damage or contamination and clean them with ESD cleaning cloth if necessary.",
    ),
    (
        "cable_wiring",
        "Cable and Wiring Inspection: Check Ethernet, USB, PCIe, M.2/Gen-Z/CEM/CDFP cables, "
        "and internal wiring for damage or loose connections, and reseat them if necessary.",
    ),
    (
        "power_supply",
        "Power Supply Inspection: Verify that PSU connections, AC input cables, and internal power harnesses "
        "are secure and free from damage or burn marks.",
    ),
    (
        "pneumatic_air",
        "Pneumatic/Air Pressure System Check: Verify that air pressure is greater than 0.6 MPa "
        "and inspect hoses and fittings for leaks or damage.",
    ),
    (
        "mechanical_function",
        "Mechanical Function Check: Verify that Carrier Plate Tau Up/Down, Tau In/Out, CDFP Home/Origin, "
        "DIMM/PCIe/M.2 movements, and locking mechanisms operate smoothly using a Golden Board where applicable.",
    ),
    (
        "sensor_safety",
        "Sensor and Safety Check: Verify that all sensors and door latches function correctly "
        "and provide the expected status indications.",
    ),
    (
        "golden_board",
        "Golden Board Verification Test: After preventive maintenance, ensure the Golden Board passes three consecutive tests.",
    ),
    (
        "pm_records_release",
        "PM Records and Final Release: Record maintenance results, issues, and replaced parts, "
        "and confirm that the fixture is functioning properly before releasing it to Production.",
    ),
]

_BSI_SUMMARY = (
    "Power off and ESD protect, inspect and clean the fixture, check interposers, probes, cables, "
    "PSU, air pressure, mechanics, sensors, then pass Golden Board three times and release to Production."
)

_BSI_NOTE = (
    "Bondi/Athena BSI: inspect DIMM, PCIe/DCSCM, and M.2 interposers. "
    "Zebra BSI: inspect Gen-Z, CEM, and CDFP interposers. "
    "Clean interposers with WD-40 contact cleaner. Replace worn interposers."
)


def _bsi_checklist(title: str) -> dict:
    return {
        "title": title,
        "description": "BSI FIXTURE",
        "summary": _BSI_SUMMARY,
        "reference": None,
        "note": _BSI_NOTE,
        "details": True,
        "sections": [(_BSI_SECTION, _BSI_TASKS)],
    }


# Each family: predicate on the test area + checklist config per PM type.
_CHECKLISTS = {
    "FBT": {
        "weekly": {
            "title": "FBT Fixture Weekly PM",
            "description": "FUNCTIONAL BOARD TEST FIXTURE",
            "summary": "Clean superficially, clean plate, validate commodities, and fill out in the asset system.",
            "reference": None,
            "note": INDYSOFT_NOTE,
            "details": True,
            "sections": [
                (_FBT_REQUIRED_SECTION, _FBT_REQUIRED),
                ("Weekly PM", _FBT_WEEKLY),
            ],
        },
        "biweekly": {
            "title": "FBT Fixture Biweekly PM",
            "description": "FUNCTIONAL BOARD TEST FIXTURE",
            "summary": (
                "Clean each fixture completely with air and vacuum: mechanical parts, actuators, screws, "
                "DIMM block, PCIe block, fans. Fill out in the asset system."
            ),
            "reference": None,
            "note": INDYSOFT_NOTE,
            "details": True,
            "sections": [
                (_FBT_REQUIRED_SECTION, _FBT_REQUIRED),
                ("Biweekly PM", _FBT_BIWEEKLY),
            ],
        },
    },
    "ICT": {
        "monthly": {
            "title": "GL6 ICT Fixtures PM - Monthly PM",
            "description": "ICT FIXTURE",
            "summary": "GL6 ICT fixtures monthly preventive maintenance.",
            "reference": None,
            "note": _ICT_NOTE,
            "details": True,
            "sections": [("Monthly PM", _ICT_FIXTURE_MONTHLY)],
        },
    },
    "KEYSIGHT": {
        "monthly": {
            "title": "Keysight i3070 System PM - Monthly PM",
            "description": "In-circuit test system monthly preventive maintenance.",
            "summary": "In-circuit test system monthly preventive maintenance.",
            "reference": "Follow the instructions in the document: DOC-001523",
            "note": _ICT_NOTE,
            "sections": [("Monthly PM", _KEYSIGHT_MONTHLY)],
        },
    },
    "BSI": {
        "weekly": _bsi_checklist("BSI Fixture Weekly PM"),
        "biweekly": _bsi_checklist("BSI Fixture Biweekly PM"),
        "monthly": _bsi_checklist("BSI Fixture Monthly PM"),
    },
}


# SQL / overview filters: area name starts with these (KEYSIGHT uses exact area 3070).
PM_TEST_AREA_PREFIXES = ("FBT", "ICT", "BSI")

# Test areas that use a checklist family without matching the family name prefix.
_TEST_AREA_FAMILY_ALIASES = {
    "3070": "KEYSIGHT",
}
PM_EXACT_TEST_AREAS = tuple(_TEST_AREA_FAMILY_ALIASES.keys())


def _normalize_project(project_name: str | None) -> str:
    name = str(project_name or "").strip()
    if name == "Hi-Lo":
        return "IC Programming"
    return name


def _family(test_area: str | None) -> str | None:
    area = (test_area or "").strip().upper()
    if not area:
        return None
    alias = _TEST_AREA_FAMILY_ALIASES.get(area)
    if alias:
        return alias
    for family in PM_TEST_AREA_PREFIXES:
        if area.startswith(family):
            return family
    return None


def _project_allows_family(family: str | None, project_name: str | None) -> bool:
    """ICT fixture PM is not used on IC Programming, Keysight, or Flying Probe."""
    if family != "ICT":
        return True
    if project_name is None:
        # Call sites without a project (admin preview) still see the GL6 list.
        return True
    return _normalize_project(project_name) not in ICT_FIXTURE_EXCLUDED_PROJECTS


def is_fbt_test_area(test_area: str | None) -> bool:
    return _family(test_area) == "FBT"


def is_ict_test_area(test_area: str | None) -> bool:
    """ICT_Mobo / ICT_Agora fixture areas (not Keysight 3070)."""
    return _family(test_area) == "ICT"


def is_keysight_test_area(test_area: str | None) -> bool:
    return _family(test_area) == "KEYSIGHT"


def is_bsi_test_area(test_area: str | None) -> bool:
    return _family(test_area) == "BSI"


def configured_pm_types() -> set[str]:
    """PM types that have a checklist in at least one test area family."""
    return {pm_type for config in _CHECKLISTS.values() for pm_type in config}


def get_pm_types(test_area: str | None, project_name: str | None = None) -> list[str]:
    """PM types configured for a test area (and project, for ICT fixtures).

    Keysight / 3070 also has Monthly PM (DOC-001523). Calibration is separate (6-month cycle).
    Weekly stays in this list so it can still be recorded. It does not count as overdue.
    """
    family = _family(test_area)
    if not family or not _project_allows_family(family, project_name):
        return []
    return [pm_type for pm_type in PM_TYPES if pm_type in _CHECKLISTS[family]]


def compliance_pm_types(test_area: str | None, project_name: str | None = None) -> list[str]:
    """PM types that decide overdue, due soon, and the fixture list columns."""
    return [pm_type for pm_type in get_pm_types(test_area, project_name) if pm_type != "weekly"]


def normalize_pm_cadence_override(value: str | None) -> str | None:
    """Return weekly|biweekly|monthly or None (family default)."""
    if value is None:
        return None
    text = str(value).strip().lower().replace(" ", "_").replace("-", "_")
    if text in ("", "default", "none", "null", "family"):
        return None
    if text not in PM_TYPES:
        raise ValueError(
            f"PM cadence must be weekly, biweekly, monthly, or default (got {value!r})"
        )
    return text


def resolve_fixture_pm_types(fixture) -> list[str]:
    """Compliance PM types for a fixture. Weekly never counts as overdue.

    A Super Admin biweekly or monthly override still replaces the family schedule.
    A weekly override does not: the fixture stays on biweekly and/or monthly.
    """
    area = getattr(fixture, "test_area", None)
    project = getattr(fixture, "project_name", None)
    family_types = get_pm_types(area, project)
    if not family_types:
        family = _family(area)
        if not family or not _project_allows_family(family, project):
            return []
    override = normalize_pm_cadence_override(getattr(fixture, "pm_cadence_override", None))
    if override in ("biweekly", "monthly"):
        return [override]
    return compliance_pm_types(area, project)


def recordable_pm_types(fixture) -> list[str]:
    """PM types a user can still complete, including optional weekly."""
    area = getattr(fixture, "test_area", None)
    project = getattr(fixture, "project_name", None)
    family_types = get_pm_types(area, project)
    compliance = resolve_fixture_pm_types(fixture)
    types = []
    for pm_type in [*compliance, *family_types]:
        if pm_type not in types:
            types.append(pm_type)
    if types and CUSTOM_PM_TYPE not in types:
        types.append(CUSTOM_PM_TYPE)
    return types


def _borrow_family_checklist(family: str, pm_type: str) -> tuple[dict | None, str | None]:
    """Prefer exact type; otherwise borrow another checklist in the same family."""
    family_map = _CHECKLISTS.get(family) or {}
    if pm_type in family_map:
        return family_map[pm_type], pm_type
    for fallback in ("monthly", "biweekly", "weekly", "quarterly"):
        if fallback in family_map:
            return family_map[fallback], fallback
    return None, None


_ITEM_ID = re.compile(r"^[a-z][a-z0-9_]{0,48}$")


def code_checklist_body(family: str, pm_type: str) -> dict | None:
    """The built-in checklist, in the shape a Super Admin edits."""
    config = _CHECKLISTS.get(family, {}).get(pm_type)
    if not config:
        return None
    return {
        "title": config["title"],
        "description": config.get("description") or "",
        "summary": config["summary"],
        "reference": config.get("reference"),
        "note": config.get("note") or "",
        "sections": [
            {"name": section, "items": [{"id": item_id, "task": task} for item_id, task in tasks]}
            for section, tasks in config["sections"]
        ],
    }


def checklist_item_ids(body: dict) -> set[str]:
    return {item["id"] for section in body.get("sections") or [] for item in section.get("items") or []}


def normalize_checklist_body(body: dict) -> dict:
    """Check a Super Admin edit and return the stored shape. Raises ValueError."""
    if not isinstance(body, dict):
        raise ValueError("Checklist must be an object")

    def text(key, limit, required=False):
        value = str(body.get(key) or "").strip()
        label = key.replace("_", " ").capitalize()
        if required and not value:
            raise ValueError(f"{label} is required")
        if len(value) > limit:
            raise ValueError(f"{label} is too long (max {limit} characters)")
        return value

    title = text("title", 200, required=True)
    description = text("description", 300)
    summary = text("summary", 1000, required=True)
    reference = text("reference", 300) or None
    note = text("note", 2000)
    raw_sections = body.get("sections")
    if not isinstance(raw_sections, list) or not raw_sections:
        raise ValueError("Add at least one section")
    if len(raw_sections) > 20:
        raise ValueError("Too many sections (max 20)")

    sections = []
    seen = set()
    for section in raw_sections:
        if not isinstance(section, dict):
            raise ValueError("Each section needs a name and tasks")
        name = str(section.get("name") or "").strip()
        if not name or len(name) > 80:
            raise ValueError("Each section needs a name (max 80 characters)")
        items_in = section.get("items")
        if not isinstance(items_in, list) or not items_in:
            raise ValueError(f"Section '{name}' needs at least one task")
        items = []
        for item in items_in:
            if not isinstance(item, dict):
                raise ValueError(f"Section '{name}' has an empty task")
            task = str(item.get("task") or "").strip()
            if not task or len(task) > 500:
                raise ValueError("Each task needs text (max 500 characters)")
            item_id = str(item.get("id") or "").strip().lower().replace(" ", "_").replace("-", "_")
            if not item_id:
                item_id = f"task_{uuid4().hex[:8]}"
            if not _ITEM_ID.match(item_id):
                raise ValueError(f"Task id '{item_id}' must be lowercase letters, numbers and underscores")
            if item_id in seen:
                raise ValueError(f"Task id '{item_id}' is used more than once")
            seen.add(item_id)
            items.append({"id": item_id, "task": task})
        sections.append({"name": name, "items": items})
    if len(seen) > 80:
        raise ValueError("Too many tasks (max 80)")
    return {
        "title": title,
        "description": description,
        "summary": summary,
        "reference": reference,
        "note": note,
        "sections": sections,
    }


def _parse_saved_body(raw) -> dict | None:
    if not raw:
        return None
    try:
        saved = json.loads(raw)
    except (TypeError, ValueError):
        return None
    return saved if isinstance(saved, dict) else None


def _saved_body(db, family: str, pm_type: str) -> dict | None:
    """Load a Super Admin override, or None. Never raise — fall back to code defaults."""
    if db is None:
        return None
    from .. import models

    try:
        row = (
            db.query(models.PMChecklistTemplate)
            .filter(
                models.PMChecklistTemplate.family == family,
                models.PMChecklistTemplate.pm_type == pm_type,
            )
            .first()
        )
    except Exception:
        # Table missing / DB blip must not block the built-in checklist.
        return None
    if row is None:
        return None
    return _parse_saved_body(row.body)


def _saved_project_body(db, project_name: str | None, test_area: str | None, pm_type: str) -> dict | None:
    """Load the list saved for this project and test area, or None."""
    project = (project_name or "").strip()
    area = (test_area or "").strip()
    if db is None or not project or not area or not pm_type:
        return None
    from .. import models

    try:
        row = (
            db.query(models.PMProjectChecklist)
            .filter(
                models.PMProjectChecklist.project_name == project,
                models.PMProjectChecklist.test_area == area,
                models.PMProjectChecklist.pm_type == pm_type,
            )
            .first()
        )
    except Exception:
        return None
    if row is None:
        return None
    saved = _parse_saved_body(row.body)
    return saved if saved and saved.get("sections") else None


def _apply_saved(config: dict, saved: dict) -> dict:
    config = deepcopy(config)
    for key in ("title", "description", "summary", "reference", "note"):
        if key in saved and saved[key] is not None:
            config[key] = saved[key]
    sections = []
    for section in saved.get("sections") or []:
        tasks = [(item["id"], item["task"]) for item in section.get("items") or [] if item.get("id")]
        if tasks:
            sections.append((section.get("name") or "Tasks", tasks))
    if sections:
        config["sections"] = sections
    return config


def _checklist_payload(pm_type: str, config: dict, project_name, test_area, customized: bool, borrowed_from=None) -> dict:
    sections = [
        {
            "name": section,
            "items": [{"id": item_id, "task": task} for item_id, task in tasks],
        }
        for section, tasks in config.get("sections") or []
    ]
    items = [
        {"id": item["id"], "section": section["name"], "task": item["task"]}
        for section in sections
        for item in section["items"]
    ]
    return {
        "pm_type": pm_type,
        "label": PM_TYPE_LABELS.get(pm_type, pm_type),
        "title": config["title"],
        "description": config.get("description"),
        "summary": config["summary"],
        "reference": config.get("reference"),
        "note": config.get("note") or "",
        "indysoft_note": INDYSOFT_NOTE,
        "interval_days": PM_INTERVAL_DAYS.get(pm_type),
        "items": items,
        "sections": sections,
        "project_name": (project_name or "").strip() or None,
        "test_area": (test_area or "").strip() or None,
        "customized": customized,
        "requires_details": bool(config.get("details")),
        "requires_board": pm_type != CUSTOM_PM_TYPE,
        "maintenance_types": [{"value": k, "label": v} for k, v in MAINTENANCE_TYPES.items()],
        "borrowed_checklist": bool(borrowed_from),
        "borrowed_from": borrowed_from,
    }


def _custom_checklist(test_area: str | None, db, project_name: str | None) -> dict:
    """Project checklist for extra or everyday PM. Empty until that project saves tasks."""
    config = {
        "title": "Customized PM",
        "description": "Extra or everyday PM for this project and test area.",
        "summary": "Record this checklist when the work is done. It does not change the scheduled PM due date.",
        "reference": None,
        "note": "",
        "details": False,
        "sections": [],
    }
    saved = _saved_project_body(db, project_name, test_area, CUSTOM_PM_TYPE)
    if saved:
        config = _apply_saved(config, saved)
    return _checklist_payload(
        CUSTOM_PM_TYPE, config, project_name, test_area, customized=bool(saved)
    )


def get_checklist(
    pm_type: str,
    test_area: str | None,
    db=None,
    project_name: str | None = None,
    *,
    allow_borrow: bool = False,
) -> dict | None:
    """Return the checklist for a PM type, test area, and project — or None when not configured.

    When allow_borrow=True (cadence override), a family without that exact checklist
    can reuse another checklist in the same family (e.g. ICT monthly tasks on a weekly cadence).
    """
    pm_type = (pm_type or "").strip().lower()
    family = _family(test_area)
    if not family or not _project_allows_family(family, project_name):
        return None
    if pm_type == CUSTOM_PM_TYPE:
        return _custom_checklist(test_area, db, project_name)
    config = _CHECKLISTS.get(family, {}).get(pm_type)
    borrowed_from = None
    if config:
        template_type = pm_type
    elif allow_borrow:
        config, template_type = _borrow_family_checklist(family, pm_type)
        borrowed_from = template_type if template_type and template_type != pm_type else None
    else:
        template_type = pm_type
    if not config:
        return None
    saved = None
    customized = False
    if project_name and test_area:
        saved = _saved_project_body(db, project_name, test_area, pm_type)
        if not saved and template_type and template_type != pm_type:
            saved = _saved_project_body(db, project_name, test_area, template_type)
        customized = bool(saved)
    if not saved:
        saved = _saved_body(db, family, template_type or pm_type)
    if saved:
        config = _apply_saved(config, saved)

    return _checklist_payload(pm_type, config, project_name, test_area, customized, borrowed_from)
