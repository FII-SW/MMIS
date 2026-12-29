"""Calibration API behaviour: due-date rules, private certificate files, bulk labels, faster import and the
weekly reminder. Run from backend/: python -m unittest tests.test_calibration_api -v"""
import asyncio
import unittest
from datetime import date, timedelta

from starlette.exceptions import HTTPException as StarletteHTTPException

from app import models
from app.models_calibration import CalibrationAsset, CalibrationRecord
from app.routes import calibration
from app.utils.calibration_jobs import collect_calibration_attention, send_calibration_reminders
from app.utils.calibration_parse import parse_certificate_text
from app.utils.protected_static import ProtectedStaticFiles
from tests.support import make_client, use_temp_uploads


class DueDateRulesTest(unittest.TestCase):
    def test_vendor_exact_internal_and_indysoft_month_end(self):
        d = date(2025, 12, 2)
        self.assertEqual(calibration._default_due(d, 6, "vendor"), date(2026, 6, 2))
        self.assertEqual(calibration._default_due(d, 6, "internal"), date(2026, 6, 30))
        self.assertEqual(calibration._default_due(d, 6, "vendor", "indysoft"), date(2026, 6, 30))
        self.assertEqual(calibration._default_due(date(2026, 8, 31), 6, "vendor"), date(2027, 2, 28))


class CalibrationApiTest(unittest.TestCase):
    def setUp(self):
        self.client, self.Session = make_client(calibration.router, calibration)
        self.folder = use_temp_uploads(calibration)
        self.asset_id = self.client.post("/calibration/assets", json={"asset_name": "Keysight_3070_28", "serial_number": "MY59250171"}).json()["asset_id"]

    def _vendor(self, cal_date="2025-12-02", **extra):
        data = {"calibration_date": cal_date, "result": "passed", "performed_by": "vendor", "vendor_name": "Keysight", **extra}
        return self.client.post(f"/calibration/assets/{self.asset_id}/records", data=data, files=[("files", ("cert.pdf", b"%PDF-1.4 test", "application/pdf"))])

    def test_vendor_due_date_defaults_exact_and_certificate_date_wins(self):
        self.assertEqual(self._vendor().json()["next_due_date"], "2026-06-02")
        explicit = self._vendor("2025-10-01", next_due_date="2026-04-15").json()
        self.assertEqual(explicit["next_due_date"], "2026-04-15")
        bad = self._vendor("2025-10-02", next_due_date="2025-09-01")
        self.assertEqual(bad.status_code, 400)

    def test_moving_date_recomputes_unless_due_date_given(self):
        rec = self._vendor().json()
        moved = self.client.patch(f"/calibration/records/{rec['record_id']}", json={"calibration_date": "2025-11-28"}).json()
        self.assertEqual(moved["next_due_date"], "2026-05-28")
        pinned = self.client.patch(f"/calibration/records/{rec['record_id']}", json={"calibration_date": "2025-11-27", "next_due_date": "2026-06-02"}).json()
        self.assertEqual(pinned["next_due_date"], "2026-06-02")

    def test_internal_record_month_end_and_certificate(self):
        r = self.client.post(
            f"/calibration/assets/{self.asset_id}/records",
            data={"calibration_date": "2026-08-05", "result": "passed", "performed_by": "internal"},
            files=[("files", ("sys.txt", b"all ok", "text/plain"))],
        ).json()
        self.assertEqual(r["next_due_date"], "2027-02-28")
        self.assertEqual({f["kind"] for f in r["files"]}, {"system_txt", "generated_certificate"})

    def test_files_are_downloaded_through_the_api_not_static_urls(self):
        rec = self._vendor().json()
        f = rec["files"][0]
        self.assertEqual(f["url"], f"/calibration/files/{f['file_id']}/download")
        res = self.client.get(f["url"])
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.content.startswith(b"%PDF"))
        self.assertEqual(self.client.get("/calibration/files/9999/download").status_code, 404)

    def test_static_uploads_refuse_calibration_folder(self):
        static = ProtectedStaticFiles(directory=str(self.folder.parent))
        for path in ("calibration/anything.pdf", "Calibration/x.pdf", "./calibration/x.pdf", "calibration/../calibration/x.pdf"):
            with self.assertRaises(StarletteHTTPException) as ctx:
                asyncio.run(static.get_response(path, {"type": "http", "method": "GET", "headers": []}))
            self.assertEqual(ctx.exception.status_code, 404, path)

    def test_bulk_labels(self):
        self._vendor(date.today().isoformat())
        other = self.client.post("/calibration/assets", json={"asset_name": "Keysight_3070_29"}).json()["asset_id"]
        self.client.post(
            f"/calibration/assets/{other}/records",
            data={"calibration_date": (date.today() - timedelta(days=200)).isoformat(), "result": "passed", "performed_by": "vendor", "vendor_name": "Keysight"},
        )
        res = self.client.get("/calibration/labels", params={"scope": "calibrated_last_30"})
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.content.count(b"/Type /Page\n") + res.content.count(b"/Type /Page "), 1)
        both = self.client.get("/calibration/labels", params={"asset_ids": f"{self.asset_id},{other}"})
        self.assertEqual(both.status_code, 200)
        self.assertGreater(len(both.content), len(res.content))
        self.assertEqual(self.client.get("/calibration/labels").status_code, 400)
        self.assertEqual(self.client.get("/calibration/labels", params={"scope": "due_this_month", "project": "Nope"}).status_code, 404)

    def test_import_matches_names_dedupes_and_is_fast(self):
        rows = ["Asset Name,Calibration Date,Result,Performed By,Certificate Number"]
        rows += [f"KEYSIGHT 3070 {n:02d},2026-02-10,Pass,Internal,C{n}" for n in range(1, 41)]
        rows += ["KEYSIGHT 3070 28,2026-02-10,Pass,Internal,C28"]  # duplicate of an earlier row
        csv_bytes = "\n".join(rows).encode()
        first = self.client.post("/calibration/import", files={"csv_file": ("x.csv", csv_bytes, "text/csv")}).json()
        self.assertEqual(first["records_created"], 40)
        self.assertEqual(first["skipped"], 1)
        self.assertEqual(first["assets_created"], 39)  # 28 already existed as Keysight_3070_28
        again = self.client.post("/calibration/import", files={"csv_file": ("x.csv", csv_bytes, "text/csv")}).json()
        self.assertEqual((again["records_created"], again["skipped"]), (0, 41))
        db = self.Session()
        rec = db.query(CalibrationRecord).filter_by(certificate_number="C28").one()
        self.assertEqual(rec.next_due_date, date(2026, 8, 31))  # IndySoft rule: end of month
        db.close()


class KeysightSyncTest(unittest.TestCase):
    def setUp(self):
        self.client, self.Session = make_client(calibration.router, calibration)
        db = self.Session()
        db.add(models.Fixture(fixture_name="Keysight_3070_30", test_area="3070", project_name="Keysight", fixture_serial_number="SN-30", asset_tag="LINE 6"))
        db.add(models.Fixture(fixture_name="Keysight_3070_31", test_area="3070", project_name="Keysight", fixture_serial_number="SN-31", asset_tag="LINE 6"))
        db.add(CalibrationAsset(asset_name="KEYSIGHT 3070 30", asset_tag="LINE 6", serial_number="SN-30", project_name="Keysight", interval_months=6, active=True))
        db.commit()
        db.close()

    def test_list_creates_missing_keysight_assets_without_mixing_30_and_31(self):
        rows = self.client.get("/calibration/assets", params={"project": "Keysight"}).json()
        names = {row["asset_name"] for row in rows}
        self.assertIn("KEYSIGHT 3070 30", names)
        self.assertIn("Keysight_3070_31", names)
        self.assertNotIn("Keysight_3070_30", names)
        thirty_one = next(row for row in rows if row["asset_name"] == "Keysight_3070_31")
        self.assertEqual(thirty_one["status"], "never")
        self.assertEqual(thirty_one["serial_number"], "SN-31")


class ReminderTest(unittest.TestCase):
    def setUp(self):
        self.client, self.Session = make_client(calibration.router, calibration)
        db = self.Session()
        today = date.today()
        for name, offset, result in [("A_overdue", -10, "passed"), ("B_soon", 12, "passed"), ("C_ok", 100, "passed"), ("D_failed", 100, "failed"), ("E_far", 45, "passed")]:
            asset = CalibrationAsset(asset_name=name, interval_months=6, active=True)
            db.add(asset)
            db.flush()
            db.add(CalibrationRecord(asset_id=asset.asset_id, calibration_date=today - timedelta(days=100), next_due_date=today + timedelta(days=offset),
                                     result=result, performed_by="internal", source="mmis"))
        db.add(CalibrationAsset(asset_name="F_never", interval_months=6, active=True))
        db.add_all(
            [
                models.Employee(employee_badge_number="B1", employee_username="admin1", employee_name="Admin One", employee_email="a@x.com", employee_access_level="admin", employee_password="x", employee_active=True),
                models.Employee(employee_badge_number="B2", employee_username="user1", employee_name="User", employee_email="u@x.com", employee_access_level="user", employee_password="x", employee_active=True),
            ]
        )
        db.commit()
        self.db = db

    def tearDown(self):
        self.db.close()

    def test_buckets(self):
        overdue, failed, soon, never = collect_calibration_attention(self.db, window_days=30)
        self.assertEqual([a.asset_name for a, *_ in overdue], ["A_overdue"])
        self.assertEqual([a.asset_name for a, *_ in failed], ["D_failed"])
        self.assertEqual([a.asset_name for a, *_ in soon], ["B_soon"])
        self.assertEqual([a.asset_name for a, *_ in never], ["F_never"])
        _, _, wider, _ = collect_calibration_attention(self.db, window_days=60)
        self.assertEqual({a.asset_name for a, *_ in wider}, {"B_soon", "E_far"})

    def test_reminder_notifies_only_admins_and_respects_settings(self):
        import app.utils.calibration_jobs as jobs

        sent_emails = []
        jobs.send_list_email = lambda *a, **k: sent_emails.append(a[0]) or True
        self.assertEqual(send_calibration_reminders(self.db), 1)
        notes = self.db.query(models.UserNotification).all()
        self.assertEqual(len(notes), 1)
        self.assertIn("1 overdue", notes[0].title)
        self.assertIn("1 never calibrated", notes[0].title)
        self.assertEqual(sent_emails, ["a@x.com"])

        self.db.add(models.AppSetting(key="calibration_reminders", value="false"))
        self.db.commit()
        self.assertEqual(send_calibration_reminders(self.db), 0)


class ParserSmokeTest(unittest.TestCase):
    def test_keysight_certificate_text(self):
        text = (
            "Certificate of Calibration\nCertificate Number WO-01271821\nModel Number E9903G\nSerial Number MY63380171\n"
            "Manufacturer Keysight Technologies\nDate of Calibration 02 Dec 2025\nTechnician ID 00359468\n"
            "As Received Conditions In specification Action Taken The equipment was adjusted. "
            "As Completed Conditions In specification Keysight considers\n"
            "the next calibration is due on 02 Jun 2026"
        )
        out = parse_certificate_text(text)
        self.assertEqual((out["calibration_date"], out["next_due_date"], out["certificate_number"]), ("2025-12-02", "2026-06-02", "WO-01271821"))
        self.assertEqual(out["serial_number"], "MY63380171")
        self.assertEqual(out["result"], "passed")

    def test_unrecognised_text_returns_no_format(self):
        self.assertIsNone(parse_certificate_text("hello world")["format"])


if __name__ == "__main__":
    unittest.main()
