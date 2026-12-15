import { useEffect, useMemo, useState } from "react";
import API from "../../api";
import { apiErrorMessage } from "../../utils/apiError";
import { fixtureDetailUrl } from "../maintenance/links";
import { isKeysightFixture } from "../../utils/keysight";

const naturalCompare = (a, b) =>
  String(a || "").localeCompare(String(b || ""), undefined, { numeric: true, sensitivity: "base" });

export default function FixturesListTab({
  projectFilter = "all",
  areaFilter = "all",
  search = "",
  onFiltersChange,
  onEdit,
  onCustomize,
}) {
  const [fixtures, setFixtures] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    API.get("/fixtures/")
      .then((res) => setFixtures(res.data || []))
      .catch((err) => {
        setFixtures([]);
        setError(apiErrorMessage(err, "Could not load fixtures."));
      })
      .finally(() => setLoading(false));
  }, []);

  const projects = useMemo(() => {
    return [...new Set(fixtures.map((fx) => fx.project_name).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b)
    );
  }, [fixtures]);

  const areas = useMemo(() => {
    return [
      ...new Set(
        fixtures
          .filter((fx) => projectFilter === "all" || fx.project_name === projectFilter)
          .map((fx) => fx.test_area)
          .filter(Boolean)
      ),
    ].sort((a, b) => a.localeCompare(b));
  }, [fixtures, projectFilter]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return fixtures
      .filter((fx) => {
        if (projectFilter !== "all" && fx.project_name !== projectFilter) return false;
        if (areaFilter !== "all" && fx.test_area !== areaFilter) return false;
        if (!q) return true;
        return [
          fx.fixture_name,
          fx.project_name,
          fx.test_area,
          fx.category,
          fx.asset_tag,
          fx.fixture_serial_number,
          fx.manufacturer,
          fx.production_line,
        ].some((v) => String(v || "").toLowerCase().includes(q));
      })
      .sort((a, b) => naturalCompare(a.fixture_name || "", b.fixture_name || ""));
  }, [fixtures, search, projectFilter, areaFilter]);

  const updateFilters = (patch) => {
    if (!onFiltersChange) return;
    onFiltersChange({
      project: projectFilter === "all" ? "" : projectFilter,
      testArea: areaFilter === "all" ? "" : areaFilter,
      q: search,
      ...patch,
    });
  };

  if (loading) {
    return <p className="text-sm text-gray-500 dark:text-gray-400">Loading fixtures…</p>;
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => updateFilters({ q: e.target.value })}
            placeholder="Search name, category, serial…"
            className="min-w-[14rem] flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
          />
          <select
            value={projectFilter}
            onChange={(e) => {
              const project = e.target.value === "all" ? "" : e.target.value;
              updateFilters({ project, testArea: "" });
            }}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
          >
            <option value="all">All projects</option>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={areas.includes(areaFilter) ? areaFilter : "all"}
            onChange={(e) =>
              updateFilters({ testArea: e.target.value === "all" ? "" : e.target.value })
            }
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
          >
            <option value="all">All test areas</option>
            {areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          {onCustomize && (
            <button
              type="button"
              onClick={() =>
                onCustomize({
                  project: projectFilter === "all" ? "" : projectFilter,
                  testArea: areaFilter === "all" ? "" : areaFilter,
                })
              }
              className="rounded-lg border border-blue-600 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-500 dark:text-blue-300 dark:hover:bg-gray-700"
            >
              Customize…
            </button>
          )}
        </div>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          {visible.length === fixtures.length
            ? `${fixtures.length} fixtures`
            : `${visible.length} of ${fixtures.length} fixtures`}
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-900/60 dark:text-gray-400">
              <tr>
                <th className="px-3 py-2">Fixture</th>
                <th className="px-3 py-2">Project</th>
                <th className="px-3 py-2">Test area</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Line</th>
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-8 text-center text-gray-500 dark:text-gray-400">
                    No fixtures match these filters.
                  </td>
                </tr>
              ) : (
                visible.map((fx) => (
                  <tr
                    key={fx.fixture_id}
                    className="border-t border-gray-100 dark:border-gray-700/80"
                  >
                    <td className="px-3 py-2 font-medium text-gray-900 dark:text-gray-100">
                      {fx.fixture_name}
                    </td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{fx.project_name}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{fx.test_area}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{fx.category || "—"}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">
                      {fx.production_line || "—"}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => onEdit(fx.fixture_id)}
                          className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          Edit
                        </button>
                        <a
                          href={fixtureDetailUrl(fx, {
                            tab: isKeysightFixture(fx) ? "calibration" : "details",
                          })}
                          className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                        >
                          {isKeysightFixture(fx) ? "Cal" : "PM"}
                        </a>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
