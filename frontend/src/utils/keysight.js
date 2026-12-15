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

export function matchCalibrationAsset(fixture, assets = []) {
  if (!fixture || !assets.length) return null;
  const nameKey = normAssetKey(fixture.fixture_name);
  const serial = String(fixture.fixture_serial_number || "").trim().toLowerCase();
  const tag = String(fixture.asset_tag || "").trim().toLowerCase();

  const bySerial =
    serial &&
    assets.find((a) => String(a.serial_number || "").trim().toLowerCase() === serial);
  if (bySerial) return bySerial;

  const byTag =
    tag && assets.find((a) => String(a.asset_tag || "").trim().toLowerCase() === tag);
  if (byTag) return byTag;

  const byName = assets.find((a) => normAssetKey(a.asset_name) === nameKey);
  if (byName) return byName;

  // Soft match: asset name contains the trailing number (e.g. KEYSIGHT 3070 01 ↔ Keysight_3070_01)
  return (
    assets.find((a) => {
      const ak = normAssetKey(a.asset_name);
      return ak && nameKey && (ak === nameKey || ak.includes(nameKey) || nameKey.includes(ak));
    }) || null
  );
}
