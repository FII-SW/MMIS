/**
 * Keysight / 3070 systems are tracked in Calibration (6-month cycle), not fixture Monthly PM.
 */

export function isKeysightFixture(fixture) {
  if (!fixture) return false;
  const project = String(fixture.project_name || "").trim().toLowerCase();
  const area = String(fixture.test_area || "").trim().toLowerCase();
  const name = String(fixture.fixture_name || "").trim().toLowerCase();
  if (project === "keysight") return true;
  if (area === "3070") return true;
  if (name.startsWith("keysight_")) return true;
  return false;
}

/** Same idea as backend calibration._norm_name — for matching fixture ↔ calibration asset. */
export function normAssetKey(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function trailingNumber(key) {
  const match = String(key || "").match(/(\d+)\s*$/);
  return match ? String(Number(match[1])) : "";
}

function nameStem(key) {
  return String(key || "")
    .replace(/\s*\d+\s*$/, "")
    .trim();
}

/** Keysight_3070_01, KEYSIGHT 3070 1, and Keysight-3070-01 are the same system. 30 is not 31. */
export function calibrationNamesMatch(left, right) {
  const a = normAssetKey(left);
  const b = normAssetKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  const aNum = trailingNumber(a);
  const bNum = trailingNumber(b);
  if (!aNum || !bNum || aNum !== bNum) return false;
  return nameStem(a) === nameStem(b);
}

function uniqueAsset(assets, predicate) {
  const hits = assets.filter(predicate);
  return hits.length === 1 ? hits[0] : null;
}

function numbersDisagree(fixture, asset) {
  const fixtureNum = trailingNumber(normAssetKey(fixture.fixture_name));
  const assetNum = trailingNumber(normAssetKey(asset.asset_name));
  return Boolean(fixtureNum && assetNum && fixtureNum !== assetNum);
}

export function matchCalibrationAsset(fixture, assets = []) {
  if (!fixture || !assets.length) return null;

  const byName = uniqueAsset(assets, (asset) => calibrationNamesMatch(fixture.fixture_name, asset.asset_name));
  if (byName) return byName;

  const serial = String(fixture.fixture_serial_number || "").trim().toLowerCase();
  if (serial) {
    const bySerial = uniqueAsset(
      assets,
      (asset) => String(asset.serial_number || "").trim().toLowerCase() === serial
    );
    if (bySerial && !numbersDisagree(fixture, bySerial)) return bySerial;
  }

  return null;
}
