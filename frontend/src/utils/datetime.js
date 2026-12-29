/**
 * Plant clocks use US Central (Chicago).
 * America/Chicago follows CST (UTC-6) and CDT (UTC-5) automatically.
 */
export const PLANT_TIME_ZONE = "America/Chicago";

function asDate(value) {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  let text = String(value).trim();
  // A timestamp with no zone is UTC from the API. Without the Z, the browser
  // reads those clock numbers as local time and the Chicago stamp shifts.
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text) && !/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(text)) {
    text = `${text.replace(" ", "T")}Z`;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function partsMap(date, options) {
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone: PLANT_TIME_ZONE, ...options });
  return Object.fromEntries(formatter.formatToParts(date).map((part) => [part.type, part.value]));
}

/** YYYY-MM-DD in plant (Chicago) time — use for calendar grouping so UTC midnight does not shift the due day. */
export function plantDayKey(value) {
  const date = asDate(value);
  if (!date) return null;
  const parts = partsMap(date, { year: "numeric", month: "2-digit", day: "2-digit" });
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** Date only in Chicago, e.g. "Oct 28, 2026". */
export function formatDate(value) {
  const date = asDate(value);
  if (!date) return "—";
  return date.toLocaleDateString("en-US", {
    timeZone: PLANT_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Date + time in Chicago, e.g. "Oct 28, 2026, 09:34 AM". */
export function formatDateTime(value) {
  const date = asDate(value);
  if (!date) return "—";
  return date.toLocaleString("en-US", {
    timeZone: PLANT_TIME_ZONE,
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Activity stamp in Chicago time, labeled CT to match the floor clock.
 * Example: "12/29/26 9:31 AM CT".
 */
export function formatDateTimeCentral(value) {
  const date = asDate(value);
  if (!date) return "—";
  const parts = partsMap(date, {
    month: "2-digit",
    day: "2-digit",
    year: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${parts.month}/${parts.day}/${parts.year} ${parts.hour}:${parts.minute} ${parts.dayPeriod} CT`;
}
