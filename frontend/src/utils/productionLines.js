/** Canonical production lines shown in fixture list filters. */
export const PRODUCTION_LINE_FILTERS = ["Line 3", "Line 5"];

/** Normalize free-text line values so "LINE 3", "line3", "Line  3" match Line 3. */
export function normalizeProductionLine(value) {
  const raw = (value || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!raw) return "";
  const compact = raw.replace(/\s+/g, "");
  if (compact === "line3" || compact === "l3") return "Line 3";
  if (compact === "line5" || compact === "l5") return "Line 5";
  const match = raw.match(/^line\s*([35])$/i);
  if (match) return `Line ${match[1]}`;
  return (value || "").trim();
}

export function productionLineMatchesFilter(fixtureLine, filter) {
  if (!filter || filter === "all") return true;
  if (filter === "none") return !normalizeProductionLine(fixtureLine);
  return normalizeProductionLine(fixtureLine) === filter;
}
