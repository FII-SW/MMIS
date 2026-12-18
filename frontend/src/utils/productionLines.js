/** Lines that always appear in the fixture filter, plus any other line stored on a fixture. */
export const STANDARD_PRODUCTION_LINES = ["Line 3", "Line 5", "Line 6", "Line 8"];

/** Normalize free-text line values so "LINE 6", "line6", "L8", and "8" match Line 6 / Line 8. */
export function normalizeProductionLine(value) {
  const raw = (value || "").trim().replace(/\s+/g, " ");
  if (!raw) return "";
  const compact = raw.toLowerCase().replace(/\s+/g, "");
  const match = compact.match(/^(?:line|l)?(\d+)$/);
  if (match && (/^line\d+$/.test(compact) || /^l\d+$/.test(compact) || /^\d+$/.test(compact))) {
    return `Line ${Number(match[1])}`;
  }
  return raw;
}

export function compareProductionLines(a, b) {
  const left = normalizeProductionLine(a);
  const right = normalizeProductionLine(b);
  const leftNum = left.match(/^Line (\d+)$/);
  const rightNum = right.match(/^Line (\d+)$/);
  if (leftNum && rightNum) return Number(leftNum[1]) - Number(rightNum[1]);
  if (leftNum) return -1;
  if (rightNum) return 1;
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

/** Distinct lines present on the fixtures, in line-number order. */
export function distinctProductionLines(values) {
  const lines = new Set();
  for (const value of values || []) {
    const line = normalizeProductionLine(value);
    if (line) lines.add(line);
  }
  return [...lines].sort(compareProductionLines);
}

export function productionLineMatchesFilter(fixtureLine, filter) {
  if (!filter || filter === "all") return true;
  if (filter === "none") return !normalizeProductionLine(fixtureLine);
  return normalizeProductionLine(fixtureLine) === filter;
}
