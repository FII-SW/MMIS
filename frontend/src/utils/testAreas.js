import {
  IC_PROGRAMMING_PROJECT,
  IC_PROGRAMMING_LEGACY_NAME,
  IC_PROGRAMMING_TEST_AREA,
} from "./icProgramming";

/** Standard test areas used across request, restock, and reports. */
export const DEFAULT_TEST_AREAS = [
  "ICT_Mobo",
  "BSI_Mobo",
  "FBT_Mobo",
  "ICT_Agora",
  "FBT_Agora",
  "TOOLS",
  "Golden_Board",
  "3070",
  "IC_Programming",
];

/** Removed from the product — never show in pickers, filters, or reports. */
export const REMOVED_TEST_AREAS = ["ORT", "L10_Racks"];

export const KEYSIGHT_PROJECT = "Keysight";
export const KEYSIGHT_TEST_AREA = "3070";

/**
 * Areas that belong to a specific project only — hidden on board-project pickers
 * (Request / Restock / Fixture Maintenance).
 */
export const PROJECT_SCOPED_TEST_AREAS = [KEYSIGHT_TEST_AREA, IC_PROGRAMMING_TEST_AREA];

/** Shared-stock areas: their items are used on fixtures from every test area of the project. */
export const PROJECT_WIDE_AREAS = ["TOOLS", "Golden_Board"];
export const usesProjectFixtures = (testArea) => PROJECT_WIDE_AREAS.includes(testArea);

/** Mobo and Agora fixtures share spare parts (FBT, BSI, ICT). */
const PLATFORM_SUFFIXES = ["Mobo", "Agora"];

/**
 * Fixture test areas to offer when requesting stock from `testArea`.
 * FBT_Mobo also lists FBT_Agora (and the reverse), same for BSI and ICT.
 */
export function siblingFixtureAreas(testArea) {
  const area = String(testArea || "").trim();
  if (!area) return [];
  const idx = area.lastIndexOf("_");
  if (idx <= 0) return [area];
  const stem = area.slice(0, idx);
  const suffix = area.slice(idx + 1);
  const matched = PLATFORM_SUFFIXES.find((name) => name.toLowerCase() === suffix.toLowerCase());
  if (!matched) return [area];
  const other = PLATFORM_SUFFIXES.find((name) => name.toLowerCase() !== suffix.toLowerCase());
  return [`${stem}_${suffix}`, `${stem}_${other}`];
}

export const sharesPlatformFixtures = (testArea) => siblingFixtureAreas(testArea).length > 1;

function normalizeProject(projectName) {
  const name = String(projectName || "").trim();
  if (name === IC_PROGRAMMING_LEGACY_NAME) return IC_PROGRAMMING_PROJECT;
  return name;
}

function isHiddenOnPicker(area) {
  return PROJECT_SCOPED_TEST_AREAS.includes(area) || REMOVED_TEST_AREAS.includes(area);
}

function isRemovedArea(area) {
  return REMOVED_TEST_AREAS.includes(area);
}

/** Board-project defaults: hide Keysight 3070 and IC_Programming. */
export const BOARD_TEST_AREAS = DEFAULT_TEST_AREAS.filter(
  (area) => !PROJECT_SCOPED_TEST_AREAS.includes(area)
);

/** Merge predefined test areas with any values found in data. */
export const getTestAreas = (fromData = []) => {
  const fromItems = fromData.filter((area) => area && !isRemovedArea(area));
  return [...new Set([...DEFAULT_TEST_AREAS, ...fromItems])].sort();
};

/** Test areas offered for a project in Request / Restock / Maintenance pickers. */
export const testAreasForProject = (projectName, fromData = []) => {
  const name = normalizeProject(projectName);
  if (name === KEYSIGHT_PROJECT) {
    return [KEYSIGHT_TEST_AREA];
  }
  if (name === IC_PROGRAMMING_PROJECT) {
    return [IC_PROGRAMMING_TEST_AREA];
  }
  const fromItems = (fromData || []).filter((area) => area && !isHiddenOnPicker(area));
  return [...new Set([...BOARD_TEST_AREAS, ...fromItems])];
};

/** When a project has exactly one test area, skip the picker. */
export const soleTestAreaForProject = (projectName) => {
  const areas = testAreasForProject(projectName);
  return areas.length === 1 ? areas[0] : null;
};

/** Stock-only areas: shown in Maintenance only when fixtures are registered there. */
const STOCK_ONLY_AREAS = ["Golden_Board"];

/** Test areas shown in Maintenance flow (TOOLS excluded), in the same order as Request. */
export const getMaintenanceTestAreas = (fromData = [], projectName = null) => {
  const name = normalizeProject(projectName);
  if (name === KEYSIGHT_PROJECT) {
    return [KEYSIGHT_TEST_AREA];
  }
  if (name === IC_PROGRAMMING_PROJECT) {
    return [IC_PROGRAMMING_TEST_AREA];
  }

  const allowedDefaults = BOARD_TEST_AREAS.filter(
    (area) => !STOCK_ONLY_AREAS.includes(area) || (fromData || []).includes(area)
  );
  const present = new Set((fromData || []).filter((area) => area && !isHiddenOnPicker(area)));
  const extras = [...present].filter((area) => !BOARD_TEST_AREAS.includes(area)).sort();
  return [...allowedDefaults, ...extras].filter((area) => area !== "TOOLS");
};
