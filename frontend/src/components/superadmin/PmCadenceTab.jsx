import { useEffect, useMemo, useState } from "react";
import API from "../../api";
import { pmTypeLabel } from "../maintenance/pmTypes";
import { apiErrorMessage } from "../../utils/apiError";
import { BUTTON_PRIMARY, BUTTON_SECONDARY, BUTTON_SMALL, CARD, FIELD, Label, Notice } from "./ui";

const ROWS_PER_PAGE = 50;

const CADENCE_OPTIONS = [
  { value: "weekly", label: "Weekly", hint: "Every week — use when production is fast" },
  { value: "biweekly", label: "Biweekly", hint: "Every 2 weeks" },
  { value: "monthly", label: "Monthly", hint: "Calendar monthly" },
  { value: "default", label: "Default (family)", hint: "Clear override — use test-area checklist" },
];

const naturalCompare = (a, b) =>
  (a || "").localeCompare(b || "", undefined, { numeric: true, sensitivity: "base" });

function cadenceLabel(fixture) {
  const override = fixture.pm_cadence_override;
  if (override) return pmTypeLabel(override);
  const defaults = fixture.pm_types_default || [];
  if (!defaults.length) return "No PM";
  return defaults.map(pmTypeLabel).join(" + ");
}

export default function PmCadenceTab() {
  const [fixtures, setFixtures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [project, setProject] = useState("");
  const [testArea, setTestArea] = useState("");
  const [search, setSearch] = useState("");
  const [filterCadence, setFilterCadence] = useState("all");
  const [selected, setSelected] = useState(() => new Set());
  const [cadence, setCadence] = useState("weekly");
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1);

  const load = async () => {
    try {
      const overview = await API.get("/maintenance/overview", { params: { pm_only: true } });
      setFixtures(
        [...(overview.data.fixtures || [])].sort((a, b) => naturalCompare(a.fixture_name, b.fixture_name))
      );
      setError("");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load fixtures."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const projects = useMemo(
    () => [...new Set(fixtures.map((f) => f.project_name).filter(Boolean))].sort(naturalCompare),
    [fixtures]
  );
  const testAreas = useMemo(
    () =>
      [
        ...new Set(
          fixtures
            .filter((f) => !project || f.project_name === project)
            .map((f) => f.test_area)
            .filter(Boolean)
        ),
      ].sort(naturalCompare),
    [fixtures, project]
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fixtures.filter((f) => {
      if (project && f.project_name !== project) return false;
      if (testArea && f.test_area !== testArea) return false;
      if (filterCadence === "overridden" && !f.pm_cadence_override) return false;
      if (filterCadence === "default" && f.pm_cadence_override) return false;
      if (["weekly", "biweekly", "monthly"].includes(filterCadence)) {
        const active = f.pm_cadence_override || (f.pm_types_default || [])[0];
        if (active !== filterCadence && !(f.pm_types || []).includes(filterCadence)) return false;
      }
      if (!q) return true;
      return [f.fixture_name, f.asset_tag, f.production_line, f.category]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
  }, [fixtures, project, testArea, filterCadence, search]);

  const pageCount = Math.max(1, Math.ceil(visible.length / ROWS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = visible.slice((currentPage - 1) * ROWS_PER_PAGE, currentPage * ROWS_PER_PAGE);
  const allVisibleSelected = visible.length > 0 && visible.every((f) => selected.has(f.fixture_id));
  const selectedCount = selected.size;

  const applyCadence = async () => {
    if (!selectedCount) {
      setError("Select at least one fixture.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await API.put("/maintenance/fixtures/pm-cadence", {
        fixture_ids: [...selected],
        cadence: cadence === "default" ? null : cadence,
      });
      const updated = res.data?.updated || 0;
      const skipped = res.data?.skipped?.length || 0;
      setNotice(
        `Updated ${updated} fixture${updated === 1 ? "" : "s"} to ${
          cadence === "default" ? "family default" : pmTypeLabel(cadence)
        }.${skipped ? ` Skipped ${skipped} (no PM family).` : ""}`
      );
      setSelected(new Set());
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not update PM cadence."));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-gray-500 dark:text-gray-400">Loading fixtures…</p>;
  }

  return (
    <div className="space-y-4">
      <div className={CARD}>
        <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">PM Cadence</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          When production is running fast and machines need PM more often, Super Admin can switch
          fixtures from Monthly to Weekly (or Biweekly). Clear the override to return to the
          test-area default.
        </p>
      </div>

      {error && <Notice type="error">{error}</Notice>}
      {notice && <Notice type="success">{notice}</Notice>}

      <div className={`${CARD} space-y-3`}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block">
            <Label>Project</Label>
            <select
              className={FIELD}
              value={project}
              onChange={(e) => {
                setProject(e.target.value);
                setTestArea("");
                setPage(1);
              }}
            >
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <Label>Test area</Label>
            <select
              className={FIELD}
              value={testArea}
              onChange={(e) => {
                setTestArea(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All test areas</option>
              {testAreas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <Label>Show</Label>
            <select
              className={FIELD}
              value={filterCadence}
              onChange={(e) => {
                setFilterCadence(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">All cadences</option>
              <option value="overridden">Overrides only</option>
              <option value="default">Family default only</option>
              <option value="weekly">Weekly active</option>
              <option value="biweekly">Biweekly active</option>
              <option value="monthly">Monthly active</option>
            </select>
          </label>
          <label className="block">
            <Label>Search</Label>
            <input
              className={FIELD}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Fixture, asset, line…"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-end gap-2 rounded-xl border border-blue-100 bg-blue-50/60 p-3 dark:border-blue-900 dark:bg-blue-950/30">
          <label className="min-w-[12rem] flex-1">
            <Label>Set selected to</Label>
            <select
              className={FIELD}
              value={cadence}
              onChange={(e) => setCadence(e.target.value)}
            >
              {CADENCE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-gray-400">
              {CADENCE_OPTIONS.find((o) => o.value === cadence)?.hint}
            </p>
          </label>
          <button
            type="button"
            className={BUTTON_PRIMARY}
            disabled={saving || !selectedCount}
            onClick={applyCadence}
          >
            {saving ? "Saving…" : `Apply to ${selectedCount || 0}`}
          </button>
          <button
            type="button"
            className={BUTTON_SECONDARY}
            disabled={!selectedCount}
            onClick={() => setSelected(new Set())}
          >
            Clear selection
          </button>
        </div>
      </div>

      <div className={`${CARD} overflow-hidden p-0`}>
        <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-4 py-2 dark:border-gray-700">
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {visible.length} fixture{visible.length === 1 ? "" : "s"}
            {selectedCount ? ` · ${selectedCount} selected` : ""}
          </p>
          <button
            type="button"
            className={BUTTON_SMALL}
            onClick={() =>
              setSelected(
                allVisibleSelected ? new Set() : new Set(visible.map((f) => f.fixture_id))
              )
            }
          >
            {allVisibleSelected ? "Unselect page list" : "Select all listed"}
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900/50 dark:text-gray-400">
              <tr>
                <th className="w-10 px-3 py-2">
                  <input
                    type="checkbox"
                    checked={pageRows.length > 0 && pageRows.every((f) => selected.has(f.fixture_id))}
                    onChange={(e) => {
                      setSelected((prev) => {
                        const next = new Set(prev);
                        pageRows.forEach((f) =>
                          e.target.checked ? next.add(f.fixture_id) : next.delete(f.fixture_id)
                        );
                        return next;
                      });
                    }}
                    aria-label="Select page"
                  />
                </th>
                <th className="px-3 py-2">Fixture</th>
                <th className="px-3 py-2">Project / Area</th>
                <th className="px-3 py-2">Family default</th>
                <th className="px-3 py-2">Active cadence</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-gray-500 dark:text-gray-400">
                    No fixtures match these filters.
                  </td>
                </tr>
              ) : (
                pageRows.map((fx) => {
                  const isSelected = selected.has(fx.fixture_id);
                  const overridden = Boolean(fx.pm_cadence_override);
                  return (
                    <tr
                      key={fx.fixture_id}
                      className={`border-t border-gray-100 dark:border-gray-700/80 ${
                        isSelected ? "bg-blue-50/70 dark:bg-blue-950/20" : ""
                      }`}
                    >
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() =>
                            setSelected((prev) => {
                              const next = new Set(prev);
                              if (next.has(fx.fixture_id)) next.delete(fx.fixture_id);
                              else next.add(fx.fixture_id);
                              return next;
                            })
                          }
                          aria-label={`Select ${fx.fixture_name}`}
                        />
                      </td>
                      <td className="px-3 py-2 font-medium text-gray-900 dark:text-gray-100">
                        {fx.fixture_name}
                      </td>
                      <td className="px-3 py-2 text-gray-600 dark:text-gray-300">
                        {fx.project_name}
                        <div className="text-xs text-gray-400">{fx.test_area}</div>
                      </td>
                      <td className="px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
                        {(fx.pm_types_default || []).map(pmTypeLabel).join(" + ") || "—"}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            overridden
                              ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                              : "border-slate-200 bg-slate-50 text-slate-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                          }`}
                        >
                          {cadenceLabel(fx)}
                          {overridden ? " · override" : ""}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {pageCount > 1 && (
          <div className="flex items-center justify-center gap-2 border-t border-gray-100 px-4 py-3 dark:border-gray-700">
            <button
              type="button"
              className={BUTTON_SMALL}
              disabled={currentPage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            <span className="text-xs text-gray-500">
              Page {currentPage} / {pageCount}
            </span>
            <button
              type="button"
              className={BUTTON_SMALL}
              disabled={currentPage >= pageCount}
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            >
              Next
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
