import { normalizeCategoryToken } from "./fixtureNaming";

/** Built-in categories always shown in the picker. */
export const DEFAULT_CATEGORIES = ["V3AD", "V2AD", "V4AE"];

export function isBuiltinCategory(name) {
  const key = normalizeCategoryToken(name).toLowerCase();
  return DEFAULT_CATEGORIES.some((c) => c.toLowerCase() === key);
}

export function categoriesForTestArea(_testArea, fromData = []) {
  const extras = (fromData || []).map(normalizeCategoryToken).filter(Boolean);
  return [...new Set([...DEFAULT_CATEGORIES, ...extras].filter(Boolean))];
}

export function mergeCategoryLists(...lists) {
  const out = [];
  const seen = new Set();
  lists.flat().forEach((raw) => {
    const name = normalizeCategoryToken(raw);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) return;
    seen.add(key);
    out.push(name);
  });
  return out;
}
