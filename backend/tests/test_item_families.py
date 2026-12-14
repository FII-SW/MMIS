"""Item families: spelling clean-up, near-duplicate detection, rename/merge, and the inventory CSV sync
(preview first, then apply). Run from backend/: python -m unittest tests.test_item_families -v"""
import unittest

from app import models
from app.routes import inventory
from app.utils.item_families import (
    build_family_index,
    canonical_family,
    clean_family,
    family_key,
    similar_groups,
    similarity_key,
)
from tests.support import make_client


class FamilyHelpersTest(unittest.TestCase):
    def test_clean_and_key(self):
        self.assertEqual(clean_family("  Black   fan "), "Black fan")
        self.assertIsNone(clean_family("   "))
        self.assertEqual(family_key("Black  FAN"), "black fan")

    def test_similarity_ignores_order_case_plural(self):
        self.assertEqual(similarity_key("fan black"), similarity_key("Black Fans"))
        self.assertEqual(similarity_key("black-fan"), similarity_key("Black fan"))
        self.assertNotEqual(similarity_key("Black fan"), similarity_key("White fan"))

    def test_canonical_reuses_most_common_spelling(self):
        index = build_family_index([("Black fan", 5), ("black fan", 1), ("Power cable", 2)])
        self.assertEqual(canonical_family(index, "BLACK FAN"), "Black fan")
        self.assertEqual(canonical_family(index, "Brand new"), "Brand new")
        self.assertIsNone(canonical_family(index, ""))

    def test_similar_groups(self):
        groups = similar_groups([("Black fan", 3), ("fan black", 1), ("Power cable", 2), ("black fans", 1)])
        self.assertEqual(len(groups), 1)
        self.assertEqual(set(groups[0]), {"Black fan", "fan black", "black fans"})


CSV_HEADER = "Item ID,Project Name,Test Area,Part Number,Item Name,Current Quantity,Family,Minimum Count\n"


class InventorySyncTest(unittest.TestCase):
    def setUp(self):
        self.client, self.Session = make_client(inventory.router, inventory)
        db = self.Session()
        db.add_all(
            [
                models.Inventory(item_name="Fan A", item_part_number="PN-1", item_current_quantity=5, item_min_count=2,
                                 project_name="Bondi Beach", test_area="FBT_Mobo", item_family="Black fan", item_type="part"),
                models.Inventory(item_name="Fan B", item_part_number="PN-2", item_current_quantity=3, item_min_count=1,
                                 project_name="Bondi Beach", test_area="FBT_Mobo", item_family="Black fan", item_type="part"),
                models.Inventory(item_name="Cable", item_part_number="PN-3", item_current_quantity=9, item_min_count=1,
                                 project_name="Astoria", test_area="ICT_Mobo", item_type="part"),
            ]
        )
        db.commit()
        db.close()

    def _post(self, csv_text, dry_run):
        return self.client.post(
            "/inventory/bulk-sync",
            files={"file": ("sync.csv", csv_text.encode(), "text/csv")},
            data={"dry_run": "true" if dry_run else "false"},
        )

    def _qty(self, part):
        db = self.Session()
        try:
            return db.query(models.Inventory).filter_by(item_part_number=part).one().item_current_quantity
        finally:
            db.close()

    def test_preview_does_not_change_anything_then_apply_does(self):
        csv_text = CSV_HEADER + "1,Bondi Beach,FBT_Mobo,PN-1,Fan A,20,black FAN,\n,Astoria,ICT_Mobo,PN-9,New cable,4,Power cable,2\n"
        preview = self._post(csv_text, True).json()
        self.assertTrue(preview["dry_run"])
        self.assertEqual((preview["updated"], preview["created"]), (1, 1))
        self.assertTrue(any("qty 5→20" in c for row in preview["preview"] for c in row["changes"]))
        self.assertEqual(self._qty("PN-1"), 5)  # nothing saved by the preview
        db = self.Session()
        self.assertEqual(db.query(models.Inventory).count(), 3)
        self.assertEqual(db.query(models.AuditLog).count(), 0)
        db.close()

        applied = self._post(csv_text, False).json()
        self.assertFalse(applied["dry_run"])
        self.assertEqual(self._qty("PN-1"), 20)
        db = self.Session()
        self.assertEqual(db.query(models.Inventory).count(), 4)
        # "black FAN" reuses the existing spelling instead of creating a new family
        self.assertEqual(db.query(models.Inventory).filter_by(item_part_number="PN-1").one().item_family, "Black fan")
        db.close()

    def test_errors_are_reported_in_preview(self):
        preview = self._post(CSV_HEADER + "999,,,,,5,,\n,Astoria,,,,,,\n", True).json()
        self.assertEqual(preview["error_count"], 2)
        self.assertEqual(preview["updated"], 0)

    def test_family_summary_and_rename_merge(self):
        db = self.Session()
        db.add(models.Inventory(item_name="Fan C", item_part_number="PN-4", item_current_quantity=1, item_min_count=0,
                                project_name="Astoria", test_area="ICT_Mobo", item_family="fan black", item_type="part"))
        db.commit()
        db.close()
        summary = self.client.get("/inventory/families/summary").json()
        self.assertEqual({f["name"] for f in summary["families"]}, {"Black fan", "fan black"})
        self.assertEqual(summary["duplicate_groups"], [["Black fan", "fan black"]])
        self.assertEqual(summary["unassigned_items"], 1)

        result = self.client.post("/inventory/families/rename", json={"from": "fan black", "to": "black FAN"}).json()
        self.assertEqual(result["to"], "Black fan")  # merged into the existing spelling
        self.assertEqual(result["items_updated"], 1)
        names = {f["name"]: f["item_count"] for f in self.client.get("/inventory/families/summary").json()["families"]}
        self.assertEqual(names, {"Black fan": 3})
        self.assertEqual(self.client.post("/inventory/families/rename", json={"from": "nope", "to": "x"}).status_code, 404)


if __name__ == "__main__":
    unittest.main()
