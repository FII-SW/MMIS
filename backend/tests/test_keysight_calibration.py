import unittest
from types import SimpleNamespace

from app.utils.keysight_calibration import (
    calibration_names_match,
    find_asset_for_import,
    match_calibration_asset,
)


class KeysightCalibrationMatchTest(unittest.TestCase):
    def test_padded_and_spaced_names_match(self):
        self.assertTrue(calibration_names_match("Keysight_3070_01", "KEYSIGHT 3070 1"))
        self.assertTrue(calibration_names_match("Keysight_3070_31", "Keysight-3070-31"))
        self.assertFalse(calibration_names_match("Keysight_3070_30", "Keysight_3070_31"))
        self.assertFalse(calibration_names_match("Keysight_3070_01", "Keysight_3070_10"))

    def test_shared_line_tag_does_not_pick_another_system(self):
        assets = [
            SimpleNamespace(asset_name="Keysight_3070_30", asset_tag="LINE 6", serial_number="SN-30"),
            SimpleNamespace(asset_name="Keysight_3070_31", asset_tag="LINE 6", serial_number="SN-31"),
        ]
        fixture = SimpleNamespace(fixture_name="Keysight_3070_31", asset_tag="LINE 6", fixture_serial_number="")
        self.assertEqual(match_calibration_asset(fixture, assets).asset_name, "Keysight_3070_31")
        self.assertIsNone(
            match_calibration_asset(
                fixture,
                [asset for asset in assets if asset.asset_name != "Keysight_3070_31"],
            )
        )

    def test_import_does_not_use_shared_tag(self):
        assets = [
            SimpleNamespace(asset_name="Keysight_3070_30", asset_tag="LINE 6", serial_number="SN-30"),
        ]
        self.assertIsNone(find_asset_for_import(assets, "KEYSIGHT 3070 31", None, "LINE 6"))
        self.assertEqual(
            find_asset_for_import(assets, "KEYSIGHT 3070 30", None, "LINE 6").asset_name,
            "Keysight_3070_30",
        )


if __name__ == "__main__":
    unittest.main()
