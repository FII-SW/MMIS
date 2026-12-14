/**
 * Detect missing numbers in Project_[Stem_Category|TestArea]_NN fixture naming
 * (e.g. Bondi Beach_FBT_Mobo_01 … _05 with _03 missing,
 *  or Bondi Beach_FBT_V3AD_01).
 */

import { parseFixtureNameParts, testAreaNameStem } from "./fixtureNaming";

export function extractFixtureSequenceNumber(fixtureName, projectName, testArea, category = "") {
  const name = String(fixtureName || "").trim();
  if (!name) return null;

  const project = String(projectName || "").trim();
  const area = String(testArea || "").trim();
  if (project && area) {
    const parsed = parseFixtureNameParts(name, project, area, category);
    if (parsed.fixtureNumber && /^\d+/.test(parsed.fixtureNumber)) {
      return Number(String(parsed.fixtureNumber).match(/^(\d+)/)[1]);
    }

    const prefix = `${project}_${area}_`;
    if (name.startsWith(prefix)) {
      const match = name.slice(prefix.length).match(/^(\d+)/);
      if (match) return Number(match[1]);
    }

    const stem = testAreaNameStem(area);
    if (stem && stem !== area) {
      const stemPrefix = `${project}_${stem}_`;
      if (name.startsWith(stemPrefix)) {
        const match = name.slice(stemPrefix.length).match(/(?:.+_)?(\d+)/);
        if (match) return Number(match[1]);
      }
    }
  }

  const trailing = name.match(/_(\d+)\s*$/);
  return trailing ? Number(trailing[1]) : null;
}

export function padSequenceNumber(n, width = 2) {
  return String(n).padStart(Math.max(width, String(n).length), "0");
}

/** Sort by trailing fixture # (_01, _02…), then full name. */
export function compareFixtureSequence(a, b) {
  const numA = extractFixtureSequenceNumber(
    a?.fixture_name,
    a?.project_name,
    a?.test_area,
    a?.category
  );
  const numB = extractFixtureSequenceNumber(
    b?.fixture_name,
    b?.project_name,
    b?.test_area,
    b?.category
  );
  if (numA != null && numB != null && numA !== numB) return numA - numB;
  if (numA != null && numB == null) return -1;
  if (numA == null && numB != null) return 1;
  return String(a?.fixture_name || "").localeCompare(String(b?.fixture_name || ""), undefined, {
    numeric: true,
    sensitivity: "base",
  });
}

/**
 * Returns missing integers between the lowest and highest numbered fixtures.
 * Only considers fixtures that end with _NN (or Project_Area_NN).
 */
export function findFixtureSequenceGaps(fixtures, projectName, testArea) {
  const numbers = [];
  let width = 2;

  (fixtures || []).forEach((fx) => {
    const n = extractFixtureSequenceNumber(
      fx.fixture_name,
      projectName || fx.project_name,
      testArea || fx.test_area,
      fx.category
    );
    if (n == null || !Number.isFinite(n) || n < 1) return;
    numbers.push(n);
    const raw = String(fx.fixture_name || "").match(/_(\d+)\s*$/);
    if (raw) width = Math.max(width, raw[1].length);
  });

  if (numbers.length < 2) {
    return { gaps: [], width, min: null, max: null, counted: numbers.length };
  }

  const present = new Set(numbers);
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const gaps = [];
  for (let i = min; i <= max; i += 1) {
    if (!present.has(i)) gaps.push(i);
  }

  return { gaps, width, min, max, counted: numbers.length };
}

/** Search token that finds Project_Area_NN or any name ending in _NN. */
export function sequenceSearchToken(n, width = 2) {
  return `_${padSequenceNumber(n, width)}`;
}
