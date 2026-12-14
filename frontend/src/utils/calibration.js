export const CAL_STATUS_META = {
  ok: { label: "In calibration", tone: "border-green-200 bg-green-50 text-green-700 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300", dot: "bg-green-500" },
  due_soon: { label: "Due soon", tone: "border-yellow-200 bg-yellow-50 text-yellow-800 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-300", dot: "bg-yellow-500" },
  overdue: { label: "Overdue", tone: "border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300", dot: "bg-red-500" },
  failed: { label: "Failed", tone: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-900/20 dark:text-rose-300", dot: "bg-rose-600" },
  never: { label: "Never calibrated", tone: "border-gray-200 bg-gray-50 text-gray-700 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-300", dot: "bg-gray-400" },
};

export const CAL_STATUS_ORDER = ["overdue", "failed", "due_soon", "never", "ok"];

export function formatCalDate(iso) {
  if (!iso) return "—";
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y) return iso;
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function describeCalDue(days) {
  if (days == null) return "Never calibrated";
  if (days < 0) return `Overdue by ${-days} day${days === -1 ? "" : "s"}`;
  if (days === 0) return "Due today";
  return `Due in ${days} day${days === 1 ? "" : "s"}`;
}

export function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const CAL_SORT_OPTIONS = [
  { id: "attention", label: "Needs attention first" },
  { id: "due", label: "Due date (soonest)" },
  { id: "recent", label: "Last calibrated (newest)" },
  { id: "name", label: "Name (A–Z)" },
];

const byName = (a, b) => a.asset_name.localeCompare(b.asset_name, undefined, { numeric: true });

export function sortCalibrationAssets(assets, sortId = "attention") {
  const list = [...assets];
  if (sortId === "name") return list.sort(byName);
  if (sortId === "due") {
    return list.sort((a, b) => (a.days_until_due ?? 1e9) - (b.days_until_due ?? 1e9) || byName(a, b));
  }
  if (sortId === "recent") {
    return list.sort((a, b) => String(b.last_calibration_date || "").localeCompare(String(a.last_calibration_date || "")) || byName(a, b));
  }
  return list.sort(
    (a, b) =>
      CAL_STATUS_ORDER.indexOf(a.status) - CAL_STATUS_ORDER.indexOf(b.status) ||
      (a.days_until_due ?? 1e9) - (b.days_until_due ?? 1e9) ||
      byName(a, b)
  );
}

export function filterCalibrationAssets(assets, { search = "", status = "all", project = "" } = {}) {
  const q = search.trim().toLowerCase();
  return assets.filter((a) => {
    if (status !== "all" && a.status !== status) return false;
    if (project && a.project_name !== project) return false;
    if (!q) return true;
    return [a.asset_name, a.asset_tag, a.serial_number, a.model, a.description, a.project_name]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });
}