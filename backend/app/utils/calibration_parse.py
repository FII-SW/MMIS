"""Read a calibration certificate PDF (Keysight vendor certificate or IndySoft-style certificate / label)
and pull out the fields MMIS needs, so the person only has to confirm them."""
import re
from datetime import date, datetime
from io import BytesIO

_DATE_FORMATS = ("%d %b %Y", "%m/%d/%Y", "%m/%d/%y", "%Y-%m-%d")


def _to_date(value: str | None) -> str | None:
    if not value:
        return None
    text = value.strip()
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _first(pattern: str, text: str, flags: int = re.I) -> str | None:
    match = re.search(pattern, text, flags)
    return match.group(1).strip() if match else None


def extract_pdf_text(content: bytes, max_pages: int = 3) -> str:
    """First pages are enough (summary + results); raises RuntimeError if pypdf isn't installed."""
    try:
        from pypdf import PdfReader
    except ImportError as exc:  # pragma: no cover - depends on server environment
        raise RuntimeError("pypdf is not installed") from exc
    reader = PdfReader(BytesIO(content))
    pages = []
    for page in reader.pages[:max_pages]:
        pages.append(page.extract_text() or "")
    return "\n".join(pages)


def parse_certificate_text(text: str) -> dict:
    """Returns suggested values; anything not found is None. Never raises on odd layouts."""
    out: dict = {
        "format": None,
        "calibration_date": None,
        "next_due_date": None,
        "certificate_number": None,
        "serial_number": None,
        "model": None,
        "manufacturer": None,
        "asset_id": None,
        "technician": None,
        "result": None,
        "action_taken": None,
    }

    # --- IndySoft certificate (internal) or label
    if re.search(r"Certificate Created With IndySoft|Calibration Result\s*:", text, re.I):
        out["format"] = "indysoft_certificate"
        out["calibration_date"] = _to_date(_first(r"Cal\.?\s*Date\s+(\d{1,2}/\d{1,2}/\d{2,4})", text))
        out["next_due_date"] = _to_date(_first(r"Cal\.?\s*Due\s*Date\s*:?\s*(\d{1,2}/\d{1,2}/\d{2,4})", text))
        out["certificate_number"] = _first(r"Cert\s*#\s*:?\s*([A-Za-z0-9-]+)", text)
        out["asset_id"] = _first(r"I\.D\.\s*:?\s*(.+)", text)
        out["serial_number"] = _first(r"Serial Number\s+([A-Za-z0-9-]+)", text)
        out["model"] = _first(r"Model Number\s+([A-Za-z0-9-]+)", text)
        out["manufacturer"] = _first(r"Manufacturer\s+(.+)", text)
        out["technician"] = _first(r"Service Technician\s+(\S+)", text)
        result = _first(r"Calibration Result\s*:\s*(\w+)", text)
        if result:
            out["result"] = "passed" if result.lower().startswith("pass") else "failed" if result.lower().startswith("fail") else None
        return out

    # --- Calibration label (7928ST style)
    if re.search(r"Last Cal\.\s*:", text, re.I) and re.search(r"Due Date\s*:", text, re.I):
        out["format"] = "label"
        out["asset_id"] = _first(r"I\.D\.\s*#?\s*:?\s*(.+)", text)
        out["calibration_date"] = _to_date(_first(r"Last Cal\.\s*:\s*(\d{1,2}/\d{1,2}/\d{2,4})", text))
        out["next_due_date"] = _to_date(_first(r"Due Date\s*:\s*(\d{1,2}/\d{1,2}/\d{2,4})", text))
        out["technician"] = _first(r"Performed By\s*:\s*(\S+)", text)
        return out

    # --- Keysight vendor certificate
    if re.search(r"Certificate of Calibration", text, re.I) and re.search(r"Date of Calibration", text, re.I):
        out["format"] = "keysight_certificate"
        out["certificate_number"] = _first(r"Certificate Number\s+([A-Za-z0-9-]+)", text)
        out["serial_number"] = _first(r"Serial Number\s+([A-Za-z0-9-]+)", text)
        out["model"] = _first(r"Model Number\s+([A-Za-z0-9-]+)", text)
        out["manufacturer"] = _first(r"Manufacturer\s+(.+)", text)
        out["calibration_date"] = _to_date(_first(r"Date of Calibration\s+(\d{1,2} \w{3} \d{4})", text))
        out["next_due_date"] = _to_date(_first(r"next calibration is due on\s+(\d{1,2} \w{3} \d{4})", text))
        out["technician"] = _first(r"Technician ID\s+(\S+)", text)

        completed = _first(r"As Completed Conditions\s+(.*?)(?:Keysight considers|Remarks or Special)", text, re.I | re.S) or ""
        received = _first(r"As Received Conditions\s+(.*?)(?:Action Taken)", text, re.I | re.S) or ""
        basis = completed or received
        if basis:
            out["result"] = "failed" if re.search(r"out of specification|not in specification", basis, re.I) else "passed"
        action = _first(r"Action Taken\s+(.*?)(?:As Completed Conditions)", text, re.I | re.S)
        if action:
            out["action_taken"] = re.sub(r"\s+", " ", action).strip(" -")
        return out

    return out


def parse_certificate_pdf(content: bytes) -> dict:
    return parse_certificate_text(extract_pdf_text(content))


def today_iso() -> str:
    return date.today().isoformat()
