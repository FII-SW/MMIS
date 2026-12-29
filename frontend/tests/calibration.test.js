import test from "node:test";
import assert from "node:assert/strict";
import { sortCalibrationAssets, filterCalibrationAssets, describeCalDue, formatCalDate } from "../src/utils/calibration.js";
import { matchCalibrationAsset } from "../src/utils/keysight.js";

const assets = [
  { asset_name: "Scope B", status: "ok", days_until_due: 120, last_calibration_date: "2026-06-30", project_name: "Bondi", serial_number: "SN-2" },
  { asset_name: "Scope A", status: "overdue", days_until_due: -5, last_calibration_date: "2025-12-31", project_name: "Bondi", serial_number: "SN-1" },
  { asset_name: "Meter 10", status: "due_soon", days_until_due: 10, last_calibration_date: "2026-01-31", project_name: "Nexus", serial_number: "SN-3" },
  { asset_name: "Meter 2", status: "never", days_until_due: null, last_calibration_date: null, project_name: "Nexus" },
];

test("default sort puts overdue first, then due soon, never, ok", () => {
  assert.deepEqual(sortCalibrationAssets(assets).map((a) => a.status), ["overdue", "due_soon", "never", "ok"]);
});

test("sort by due date puts uncalibrated assets last", () => {
  assert.equal(sortCalibrationAssets(assets, "due").at(-1).asset_name, "Meter 2");
});

test("sort by name is natural (Meter 2 before Meter 10) and does not mutate input", () => {
  const before = assets.map((a) => a.asset_name);
  const names = sortCalibrationAssets(assets, "name").map((a) => a.asset_name);
  assert.deepEqual(names.slice(0, 2), ["Meter 2", "Meter 10"]);
  assert.deepEqual(assets.map((a) => a.asset_name), before);
});

test("sort by recent puts the newest calibration first", () => {
  assert.equal(sortCalibrationAssets(assets, "recent")[0].asset_name, "Scope B");
});

test("filters combine status, project and search", () => {
  assert.equal(filterCalibrationAssets(assets, { status: "overdue" }).length, 1);
  assert.equal(filterCalibrationAssets(assets, { project: "Nexus" }).length, 2);
  assert.equal(filterCalibrationAssets(assets, { search: "sn-3" })[0].asset_name, "Meter 10");
  assert.equal(filterCalibrationAssets(assets, { project: "Bondi", status: "ok" }).length, 1);
  assert.equal(filterCalibrationAssets(assets, {}).length, 4);
});

test("due-date wording", () => {
  assert.equal(describeCalDue(null), "Never calibrated");
  assert.equal(describeCalDue(-1), "Overdue by 1 day");
  assert.equal(describeCalDue(-5), "Overdue by 5 days");
  assert.equal(describeCalDue(0), "Due today");
  assert.equal(describeCalDue(1), "Due in 1 day");
  assert.equal(formatCalDate(null), "—");
});

test("Keysight 31 does not reuse Keysight 30 calibration", () => {
  const assets = [
    { asset_name: "Keysight_3070_30", asset_tag: "LINE 6", serial_number: "SN-30" },
    { asset_name: "Keysight_3070_31", asset_tag: "LINE 6", serial_number: "SN-31" },
    { asset_name: "Keysight_3070_03", asset_tag: "LINE 6", serial_number: "SN-03" },
  ];
  const fixture31 = {
    fixture_name: "Keysight_3070_31",
    asset_tag: "LINE 6",
    fixture_serial_number: "",
  };
  assert.equal(matchCalibrationAsset(fixture31, assets).asset_name, "Keysight_3070_31");
  assert.equal(
    matchCalibrationAsset(fixture31, assets.filter((asset) => asset.asset_name !== "Keysight_3070_31")),
    null
  );
  assert.equal(
    matchCalibrationAsset({ fixture_name: "Keysight_3070_01" }, [{ asset_name: "KEYSIGHT 3070 1" }]).asset_name,
    "KEYSIGHT 3070 1"
  );
  assert.equal(matchCalibrationAsset({ fixture_name: "Keysight_3070_10" }, [{ asset_name: "Keysight_3070_01" }]), null);
});
