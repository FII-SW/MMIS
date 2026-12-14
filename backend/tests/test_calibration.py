import importlib.util
import unittest
from datetime import date
from types import SimpleNamespace

from app.routes.calibration import _add_months, _due_date, _norm_name, _norm_performer, _norm_result, _parse_date, _status_for

HAS_REPORTLAB = importlib.util.find_spec("reportlab") is not None


def _record(next_due, result="passed"):
    return SimpleNamespace(next_due_date=next_due, result=result)


class CalibrationRulesTest(unittest.TestCase):
    def test_six_month_cycle(self):
        self.assertEqual(_add_months(date(2026, 1, 15), 6), date(2026, 7, 15))
        self.assertEqual(_add_months(date(2026, 8, 31), 6), date(2027, 2, 28))
        self.assertEqual(_add_months(date(2026, 12, 10), 6), date(2027, 6, 10))

    def test_moving_calibration_date_moves_due_date(self):
        # Vendor calibrated Friday; certificates uploaded the following Tuesday.
        friday, tuesday = date(2026, 12, 4), date(2026, 12, 8)
        self.assertEqual(_add_months(friday, 6), date(2027, 6, 4))
        # Month-end rule: both land on 6/30, so only dates in different months differ.
        self.assertEqual(_due_date(friday, 6), date(2027, 6, 30))
        self.assertEqual(_due_date(date(2026, 11, 30), 6), date(2027, 5, 31))
        self.assertNotEqual(_due_date(date(2026, 11, 30), 6), _due_date(date(2026, 12, 1), 6))

    def test_indysoft_month_end_due_date(self):
        # From the real IndySoft certificate / label: cal 8/5/2026 -> due 2/28/2027.
        self.assertEqual(_due_date(date(2026, 8, 5), 6), date(2027, 2, 28))
        self.assertEqual(_due_date(date(2026, 8, 23), 6), date(2027, 2, 28))

    def test_asset_name_normalisation(self):
        self.assertEqual(_norm_name("KEYSIGHT 3070 28"), _norm_name("Keysight_3070_28"))

    def test_parsers(self):
        self.assertEqual(_parse_date("12/04/2026"), date(2026, 12, 4))
        self.assertEqual(_parse_date("2026-12-04 00:00:00"), date(2026, 12, 4))
        self.assertEqual(_norm_result("Pass"), "passed")
        self.assertEqual(_norm_result("OUT OF TOLERANCE"), "failed")
        self.assertEqual(_norm_performer("External"), "vendor")
        self.assertEqual(_norm_performer("In-house"), "internal")

    def test_status(self):
        today = date.today()
        self.assertEqual(_status_for(None, None), "never")
        self.assertEqual(_status_for(None, _record(date(2000, 1, 1))), "overdue")
        self.assertEqual(_status_for(None, _record(date(2000, 1, 1), "failed")), "failed")
        from datetime import timedelta
        self.assertEqual(_status_for(None, _record(today + timedelta(days=10))), "due_soon")
        self.assertEqual(_status_for(None, _record(today + timedelta(days=120))), "ok")

    @unittest.skipUnless(HAS_REPORTLAB, "reportlab not installed")
    def test_internal_certificate_pdf(self):
        from app.utils.calibration_pdf import build_internal_certificate_pdf

        asset = SimpleNamespace(asset_name="Keysight_3070_01", asset_tag="T1", serial_number="S1", model="i3070", manufacturer="Keysight", project_name="Keysight", description="Keysight 3070", interval_months=6)
        record = SimpleNamespace(result="passed", calibration_date=date(2026, 12, 4), next_due_date=date(2027, 6, 4), notes="ok", technician="Tech", certificate_number="MMIS-CAL-000001")
        pdf = build_internal_certificate_pdf(asset, record, "Tech", [("out.txt", "line1\nline2")])
        self.assertTrue(pdf.startswith(b"%PDF"))
        from app.utils.calibration_pdf import build_label_pdf

        self.assertTrue(build_label_pdf(asset, record, "Tech").startswith(b"%PDF"))


if __name__ == "__main__":
    unittest.main()
