/**
 * Fixture display names:
 *   legacy:  {project}_{test_area}_{number}           → Bondi Beach_FBT_Agora_01
 *   with category: {project}_{stem}_{category}_{number} → Bondi Beach_FBT_V3AD_01
 *
 * For compound areas (FBT_Agora, ICT_Mobo, …) the stem is the prefix (FBT / ICT)
 * and the old suffix (Agora / Mobo) becomes the default category the user can change.
 */

/** Platform / variant suffixes historically baked into test_area. */
export const TEST_AREA_PLATFORM_SUFFIXES = ["Agora", "Mobo"];

export function normalizeCategoryToken(value) {
  return String(value || "")
    .trim()
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

/** FBT_Agora → FBT; TOOLS → TOOLS; Golden_Board → Golden_Board */
export function testAreaNameStem(testArea) {
  const area = String(testArea || "").trim();
  if (!area) return "";
  const idx = area.lastIndexOf("_");
  if (idx <= 0) return area;
  const suffix = area.slice(idx + 1);
  if (TEST_AREA_PLATFORM_SUFFIXES.some((s) => s.toLowerCase() === suffix.toLowerCase())) {
    return area.slice(0, idx);
  }
  return area;
}

/** FBT_Agora → Agora; TOOLS → "" */
export function defaultCategoryForTestArea(testArea) {
  const area = String(testArea || "").trim();
  if (!area) return "";
  const idx = area.lastIndexOf("_");
  if (idx <= 0) return "";
  const suffix = area.slice(idx + 1);
  if (TEST_AREA_PLATFORM_SUFFIXES.some((s) => s.toLowerCase() === suffix.toLowerCase())) {
    return suffix;
  }
  return "";
}

/** True when this test area expects a category in the fixture name (FBT / ICT / BSI compound areas). */
export function categoryRequiredForTestArea(testArea) {
  return Boolean(defaultCategoryForTestArea(testArea));
}

export function composeFixtureName({ projectName, testArea, category, fixtureNumber }) {
  const project = String(projectName || "").trim();
  const area = String(testArea || "").trim();
  const number = String(fixtureNumber || "").trim();
  const cat = normalizeCategoryToken(category);
  if (!project || !area || !number) return "";
  if (cat) {
    const stem = testAreaNameStem(area) || area;
    return `${project}_${stem}_${cat}_${number}`;
  }
  return `${project}_${area}_${number}`;
}

/**
 * Pull category + trailing number out of a stored fixture_name.
 * Prefers the DB category when present.
 */
export function parseFixtureNameParts(fixtureName, projectName, testArea, categoryFromDb = "") {
  const name = String(fixtureName || "").trim();
  const project = String(projectName || "").trim();
  const area = String(testArea || "").trim();
  const knownCategory = normalizeCategoryToken(categoryFromDb);

  if (!name) return { category: knownCategory, fixtureNumber: "" };

  if (project && area && knownCategory) {
    const stem = testAreaNameStem(area) || area;
    const prefix = `${project}_${stem}_${knownCategory}_`;
    if (name.startsWith(prefix)) {
      return { category: knownCategory, fixtureNumber: name.slice(prefix.length) };
    }
  }

  if (project && area) {
    const legacyPrefix = `${project}_${area}_`;
    if (name.startsWith(legacyPrefix)) {
      return { category: knownCategory || defaultCategoryForTestArea(area), fixtureNumber: name.slice(legacyPrefix.length) };
    }

    const stem = testAreaNameStem(area);
    if (stem && stem !== area) {
      const stemPrefix = `${project}_${stem}_`;
      if (name.startsWith(stemPrefix)) {
        const rest = name.slice(stemPrefix.length);
        const parts = rest.split("_").filter(Boolean);
        if (parts.length >= 2) {
          return {
            category: knownCategory || parts.slice(0, -1).join("_"),
            fixtureNumber: parts[parts.length - 1],
          };
        }
        return { category: knownCategory, fixtureNumber: rest };
      }
    }
  }

  const trailing = name.match(/_([^_]+)$/);
  return {
    category: knownCategory,
    fixtureNumber: trailing ? trailing[1] : name,
  };
}
