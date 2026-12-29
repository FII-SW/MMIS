import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import API from "../api";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import BulkDescriptorEditor from "../components/maintenance/BulkDescriptorEditor";
import FixturePMTable from "../components/maintenance/FixturePMTable";
import FloorOpsWorkBanner from "../components/maintenance/FloorOpsWorkBanner";
import useStickyState from "../components/maintenance/useStickyState";
import { isAdminUser, isViewerUser } from "../utils/auth";
import {
  FIXTURE_MAINTENANCE_TITLE,
  MAINTENANCE_DASHBOARD_URL,
  MAINTENANCE_PROJECTS_URL,
  fixtureDetailUrl,
  testAreaUrl,
} from "../components/maintenance/links";
import {
  PM_FILTER_STATES,
  PM_STATE_META,
  PM_STATE_RANK as STATE_RANK,
  activePMCount,
} from "../components/maintenance/pmStatus";
import { PM_TYPE_LABELS } from "../components/maintenance/pmTypes";
import { soleTestAreaForProject } from "../utils/testAreas";
import { fixtureMatchesSearch } from "../utils/fixtureSearch";
import { isKeysightFixture, matchCalibrationAsset } from "../utils/keysight";
import {
  compareFixtureSequence,
  findFixtureSequenceGaps,
  padSequenceNumber,
  sequenceSearchToken,
} from "../utils/fixtureSequence";
import { LIFECYCLE_OPTIONS } from "../utils/fixtureLifecycle";
import {
  STANDARD_PRODUCTION_LINES,
  distinctProductionLines,
  productionLineMatchesFilter,
} from "../utils/productionLines";
import { apiErrorMessage } from "../utils/apiError";
import { navigateFrom } from "../utils/navigation";

const PAUSE_REASON_SUGGESTIONS = [
  "Spare / not in use",
  "Down for repair",
  "Sent out for rework",
  "Line not running",
];

const PAGE_SIZES = [25, 50, 100];
const PM_TYPE_ORDER = Object.keys(PM_TYPE_LABELS);

const naturalCompare = (a, b) =>
  (a || "").localeCompare(b || "", undefined, { numeric: true, sensitivity: "base" });

function urgencyCompare(a, b) {
  const rankA = a.pm.state ? STATE_RANK[a.pm.state] : 9;
  const rankB = b.pm.state ? STATE_RANK[b.pm.state] : 9;
  if (rankA !== rankB) return rankA - rankB;
  const dueA = a.pm.days_until_due ?? Infinity;
  const dueB = b.pm.days_until_due ?? Infinity;
  if (dueA !== dueB) return dueA - dueB;
  return compareFixtureSequence(a, b);
}

function textCompare(field) {
  return (a, b) => {
    const valueA = a[field];
    const valueB = b[field];
    if (!valueA && valueB) return 1;
    if (valueA && !valueB) return -1;
    return naturalCompare(valueA, valueB) || compareFixtureSequence(a, b);
  };
}

const COMPARATORS = {
  urgency: urgencyCompare,
  name: compareFixtureSequence,
  category: textCompare("category"),
  lifecycle: (a, b) =>
    naturalCompare(a.lifecycle_status || "production", b.lifecycle_status || "production") ||
    compareFixtureSequence(a, b),
  line: textCompare("production_line"),
};

const SORT_OPTIONS = [
  { value: "name", label: "Sequence order" },
  { value: "urgency", label: "Most urgent first" },
  { value: "lifecycle", label: "Status (Production / Hold)" },
  { value: "category", label: "Category" },
  { value: "line", label: "Production line" },
];

function StatusPill({ label, value, active, onClick, meta }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold shadow-sm transition-all ${
        meta ? meta.tile : "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-200"
      } ${active ? "ring-2 ring-blue-600 ring-offset-1 dark:ring-offset-gray-900" : "hover:shadow-md"}`}
    >
      {meta && <span className={`h-2 w-2 rounded-full ${meta.dot}`} />}
      {label}
      <span className="rounded-full bg-white/70 px-1.5 text-xs dark:bg-black/20">{value}</span>
    </button>
  );
}

function SearchIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path
        fillRule="evenodd"
        d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.45 4.39l3.08 3.08a.75.75 0 11-1.06 1.06l-3.08-3.08A7 7 0 012 9z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export default function MaintenanceWorkPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const project = params.get("project");
  const testArea = params.get("test_area");
  const allMode = !project && params.get("all") === "1";
  const rawStatus = params.get("status") || "all";
  const stateFilter = rawStatus;

  const [fixtures, setFixtures] = useState([]);
  const [calibrationAssets, setCalibrationAssets] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  // Default: sequence order (_01, _02…) — reset sticky key so Line/urgency prefs don't stick.
  const [sortKey, setSortKey] = useStickyState("mmis:pm-work:sort-v3", "name");
  const [sortDir, setSortDir] = useStickyState("mmis:pm-work:sort-dir-v3", "asc");
  const [lineFilter, setLineFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [lifecycleFilter, setLifecycleFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useStickyState("mmis:pm-work:page-size", PAGE_SIZES[0]);
  const [bulkEditing, setBulkEditing] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [pauseBusy, setPauseBusy] = useState(false);
  const [showBulkPause, setShowBulkPause] = useState(false);
  const [bulkPauseReason, setBulkPauseReason] = useState("");
  const isAdmin = isAdminUser();
  const canPausePm = !isViewerUser();

  const handleBulkSaved = async (updates) => {
    setBulkEditing(false);
    setSavedMessage(`Saved fixture info for ${updates.length} fixture${updates.length === 1 ? "" : "s"}.`);
    // Reload so On Hold fixtures drop out of overdue / due-soon PM states.
    try {
      const query = allMode ? { pm_only: true } : { project };
      if (testArea) query.test_area = testArea;
      const res = await API.get("/maintenance/overview", { params: query });
      setFixtures(res.data?.fixtures || []);
    } catch {
      const byId = Object.fromEntries(updates.map((u) => [u.fixture_id, u]));
      setFixtures((prev) =>
        prev.map((fx) => (byId[fx.fixture_id] ? { ...fx, ...byId[fx.fixture_id] } : fx))
      );
    }
  };
  const [error, setError] = useState("");

  useEffect(() => {
    if (!project && !allMode) {
      navigate(MAINTENANCE_PROJECTS_URL, { replace: true });
      return;
    }

    setLoading(true);
    setError("");
    const query = allMode ? { pm_only: true } : { project };
    if (testArea) query.test_area = testArea;
    const keysightList = String(project || "").trim().toLowerCase() === "keysight" || String(testArea || "").trim() === "3070";
    Promise.all([
      API.get("/maintenance/overview", { params: query }),
      keysightList ? API.get("/calibration/assets", { params: { project: "Keysight" } }).catch(() => ({ data: [] })) : Promise.resolve({ data: [] }),
    ])
      .then(([res, cal]) => {
        setFixtures(res.data?.fixtures || []);
        setCalibrationAssets(cal.data || []);
        setSummary(res.data?.summary || null);
        setSelectedIds(new Set());
      })
      .catch((err) => {
        console.error("Error loading fixtures:", err);
        setFixtures([]);
        setCalibrationAssets([]);
        setSummary(null);
        setError("Failed to load fixtures. Please try again.");
      })
      .finally(() => setLoading(false));
  }, [project, testArea, allMode, navigate]);

  const reloadFixtures = async () => {
    const query = allMode ? { pm_only: true } : { project };
    if (testArea) query.test_area = testArea;
    const res = await API.get("/maintenance/overview", { params: query });
    setFixtures(res.data?.fixtures || []);
    setSummary(res.data?.summary || null);
    if (String(project || "").trim().toLowerCase() === "keysight" || String(testArea || "").trim() === "3070") {
      const cal = await API.get("/calibration/assets", { params: { project: "Keysight" } }).catch(() => ({ data: [] }));
      setCalibrationAssets(cal.data || []);
    }
  };

  const setStateFilter = (value) => {
    const next = new URLSearchParams(params);
    if (value === "all") next.delete("status");
    else next.set("status", value);
    setParams(next, { replace: true });
  };

  const categoryOptions = useMemo(() => {
    const set = new Set();
    fixtures.forEach((fx) => {
      const cat = (fx.category || "").trim();
      if (cat) set.add(cat);
    });
    return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [fixtures]);

  const lineOptions = useMemo(
    () =>
      distinctProductionLines([
        ...STANDARD_PRODUCTION_LINES,
        ...fixtures.map((fx) => fx.production_line),
      ]),
    [fixtures]
  );
  const hasUnassignedLine = useMemo(
    () => fixtures.some((fx) => !String(fx.production_line || "").trim()),
    [fixtures]
  );

  const visibleFixtures = useMemo(() => {
    const q = search.trim().toLowerCase();
    const withCalibration = fixtures.map((fx) =>
      isKeysightFixture(fx) ? { ...fx, calibration: matchCalibrationAsset(fx, calibrationAssets) } : fx
    );
    const filtered = withCalibration.filter((fx) => {
      if (stateFilter !== "all" && fx.pm.state !== stateFilter) return false;
      const life = fx.lifecycle_status || "production";
      if (lifecycleFilter !== "all" && life !== lifecycleFilter) return false;
      if (!productionLineMatchesFilter(fx.production_line, lineFilter)) return false;
      if (categoryFilter !== "all" && (fx.category || "").trim() !== categoryFilter) return false;
      if (!q) return true;
      return fixtureMatchesSearch(fx, search);
    });
    const compare = COMPARATORS[sortKey] || urgencyCompare;
    const sorted = [...filtered].sort(compare);
    if (sortDir === "desc") sorted.reverse();
    return sorted;
  }, [fixtures, calibrationAssets, search, stateFilter, lifecycleFilter, lineFilter, categoryFilter, sortKey, sortDir]);

  const pmTypeColumns = useMemo(() => {
    const present = new Set(fixtures.flatMap((fx) => fx.pm?.pm_types || []));
    return PM_TYPE_ORDER.filter((type) => present.has(type));
  }, [fixtures]);

  const sequenceGaps = useMemo(() => {
    if (allMode || !project || !testArea) return { gaps: [], width: 2 };
    return findFixtureSequenceGaps(fixtures, project, testArea);
  }, [fixtures, project, testArea, allMode]);

  const searchMissingNumber = (n) => {
    setSearch(sequenceSearchToken(n, sequenceGaps.width));
    setStateFilter("all");
    setLifecycleFilter("all");
    setLineFilter("all");
    setCategoryFilter("all");
    setSortKey("name");
    setSortDir("asc");
  };

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
  }, [search, stateFilter, lifecycleFilter, lineFilter, categoryFilter, sortKey, sortDir, pageSize]);

  const selectedPausedCount = useMemo(() => {
    if (!selectedIds.size) return 0;
    return fixtures.filter((fx) => selectedIds.has(fx.fixture_id) && (fx.pm_paused || fx.pm?.state === "paused"))
      .length;
  }, [fixtures, selectedIds]);

  const selectedActiveCount = useMemo(() => {
    if (!selectedIds.size) return 0;
    return fixtures.filter(
      (fx) => selectedIds.has(fx.fixture_id) && !(fx.pm_paused || fx.pm?.state === "paused")
    ).length;
  }, [fixtures, selectedIds]);

  const toggleSelect = (fixtureId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fixtureId)) next.delete(fixtureId);
      else next.add(fixtureId);
      return next;
    });
  };

  const toggleSelectAllPage = (checked) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      pageFixtures.forEach((fx) => {
        if (checked) next.add(fx.fixture_id);
        else next.delete(fx.fixture_id);
      });
      return next;
    });
  };

  const isPausedFixture = (fx) => Boolean(fx.pm_paused || fx.pm?.state === "paused");

  const pausedVisible = useMemo(
    () => visibleFixtures.filter((fx) => fx.pm_paused || fx.pm?.state === "paused"),
    [visibleFixtures]
  );

  const selectAllPaused = () => {
    setSelectedIds(new Set(pausedVisible.map((fx) => fx.fixture_id)));
  };

  const bulkSetPause = async (paused, reason = null, explicitIds = null) => {
    const idSet = explicitIds ? new Set(explicitIds) : selectedIds;
    const ids = fixtures
      .filter((fx) => {
        if (!idSet.has(fx.fixture_id)) return false;
        const isPaused = isPausedFixture(fx);
        return paused ? !isPaused : isPaused;
      })
      .map((fx) => fx.fixture_id);
    if (!ids.length) return;
    setPauseBusy(true);
    setError("");
    try {
      const res = await API.put("/maintenance/fixtures/pm-pause", {
        fixture_ids: ids,
        paused,
        reason: paused ? reason : null,
      });
      const updated = res.data?.updated || 0;
      setSavedMessage(
        paused
          ? `Paused PM on ${updated} fixture${updated === 1 ? "" : "s"}.`
          : `Resumed PM on ${updated} fixture${updated === 1 ? "" : "s"}.`
      );
      setSelectedIds(new Set());
      setShowBulkPause(false);
      setBulkPauseReason("");
      await reloadFixtures();
    } catch (err) {
      setError(apiErrorMessage(err, paused ? "Could not pause PM." : "Could not resume PM."));
    } finally {
      setPauseBusy(false);
    }
  };

  const pageCount = Math.max(1, Math.ceil(visibleFixtures.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const pageFixtures = visibleFixtures.slice(pageStart, pageStart + pageSize);

  const handleSort = (column) => {
    if (column === sortKey) {
      setSortDir((dir) => (dir === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(column);
      setSortDir("asc");
    }
  };

  const openFixture = (fx, pmType) => {
    if (pmType === "calibration" && fx.calibration?.asset_id) {
      navigateFrom(navigate, location, `/dashboard/calibration/${fx.calibration.asset_id}`);
      return;
    }
    const target = allMode
      ? fx
      : { fixture_id: fx.fixture_id, project_name: project, test_area: testArea };
    navigateFrom(navigate, location, fixtureDetailUrl(target, pmType ? { tab: pmType } : {}));
  };

  const filtersActive =
    Boolean(search.trim()) ||
    lineFilter !== "all" ||
    categoryFilter !== "all" ||
    stateFilter !== "all" ||
    lifecycleFilter !== "all";
  const clearFilters = () => {
    setSearch("");
    setLineFilter("all");
    setCategoryFilter("all");
    setLifecycleFilter("all");
    setStateFilter("all");
  };

  if (!project && !allMode) return null;

  const handleBack = () => {
    if (allMode) {
      navigate(MAINTENANCE_DASHBOARD_URL);
      return;
    }
    // Keysight skips the test-area picker — Back goes to projects.
    if (testArea && !soleTestAreaForProject(project)) {
      navigate(testAreaUrl(project));
      return;
    }
    navigate(MAINTENANCE_PROJECTS_URL);
  };

  if (loading) {
    return <PageLoadingState title={FIXTURE_MAINTENANCE_TITLE} onBack={handleBack} message="Loading fixtures..." />;
  }

  const locationLabel = allMode
    ? "All projects · PM fixtures"
    : testArea
      ? `${project} • ${testArea}`
      : project;
  const hasPM = (summary?.pm_applicable || 0) > 0;
  const activeCount = activePMCount(summary);
  const upToDatePct = activeCount
    ? Math.round((((summary.ok || 0) + (summary.due_soon || 0)) / activeCount) * 100)
    : 0;
  const lifecycleCounts = fixtures.reduce(
    (acc, fx) => {
      const key = fx.lifecycle_status || "production";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    },
    { production: 0, on_hold: 0, development: 0 }
  );

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <PageHeaderWithBack title={FIXTURE_MAINTENANCE_TITLE} onBack={handleBack} />

      <div className="mx-auto max-w-7xl space-y-3 px-2 pb-6">
        <FloorOpsWorkBanner
          project={project}
          testArea={testArea}
          allMode={allMode}
          fixtureCount={fixtures.length}
          lifecycleCounts={lifecycleCounts}
          lifecycleFilter={lifecycleFilter}
          onLifecycleFilter={setLifecycleFilter}
          overdue={summary?.overdue || 0}
          dueSoon={summary?.due_soon || 0}
          upToDatePct={hasPM ? upToDatePct : 0}
          pmTypes={pmTypeColumns.map((t) => PM_TYPE_LABELS[t])}
        />

        {hasPM && (
          <div className="flex flex-wrap justify-center gap-2">
            <StatusPill label="All" value={fixtures.length} active={stateFilter === "all"} onClick={() => setStateFilter("all")} />
            {PM_FILTER_STATES.filter((state) => summary[state] > 0).map((state) => (
              <StatusPill
                key={state}
                label={state === "paused" ? "Paused" : PM_STATE_META[state].label}
                value={summary[state]}
                meta={PM_STATE_META[state]}
                active={stateFilter === state}
                onClick={() => setStateFilter(stateFilter === state ? "all" : state)}
              />
            ))}
          </div>
        )}

        {fixtures.length > 0 && (
          <div className="sticky top-0 z-10 rounded-xl border bg-white/95 p-3 shadow-sm backdrop-blur dark:border-gray-700 dark:bg-gray-800/95">
            <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
              <div className="relative flex-1">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-gray-400">
                  <SearchIcon />
                </span>
                <input
                  type="text"
                  placeholder="Search name, # (e.g. _03), asset, serial, line…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-9 pr-9 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white dark:focus:ring-blue-900"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute inset-y-0 right-2 flex items-center px-1 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    ✕
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={lifecycleFilter}
                  onChange={(e) => setLifecycleFilter(e.target.value)}
                  aria-label="Filter by fixture status"
                  className="rounded-lg border border-gray-300 bg-white p-2.5 text-sm shadow-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                >
                  <option value="all">All statuses</option>
                  {LIFECYCLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <select
                  value={
                    lineFilter === "none" || lineOptions.includes(lineFilter) ? lineFilter : "all"
                  }
                  onChange={(e) => setLineFilter(e.target.value)}
                  aria-label="Filter by production line"
                  className="rounded-lg border border-gray-300 bg-white p-2.5 text-sm shadow-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                >
                  <option value="all">All lines</option>
                  {lineOptions.map((line) => (
                    <option key={line} value={line}>
                      {line}
                    </option>
                  ))}
                  {hasUnassignedLine && <option value="none">No line</option>}
                </select>
                {categoryOptions.length > 0 && (
                  <select
                    value={categoryOptions.includes(categoryFilter) ? categoryFilter : "all"}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    aria-label="Filter by category"
                    className="rounded-lg border border-gray-300 bg-white p-2.5 text-sm shadow-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                  >
                    <option value="all">All categories</option>
                    {categoryOptions.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={sortKey}
                  onChange={(e) => {
                    setSortKey(e.target.value);
                    setSortDir("asc");
                  }}
                  aria-label="Sort fixtures"
                  className="rounded-lg border border-gray-300 bg-white p-2.5 text-sm shadow-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      Sort: {opt.label}
                    </option>
                  ))}
                </select>
                {isAdmin && !bulkEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setSavedMessage("");
                      setBulkEditing(true);
                    }}
                    className="rounded-lg border border-blue-600 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-500 dark:text-blue-300 dark:hover:bg-gray-700"
                  >
                    Edit status &amp; info
                  </button>
                )}
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500 dark:text-gray-400">
              <span>
                {visibleFixtures.length === fixtures.length
                  ? `${fixtures.length} fixtures`
                  : `${visibleFixtures.length} of ${fixtures.length} fixtures match`}
                {stateFilter !== "all" && ` · ${stateFilter === "paused" ? "Paused" : PM_STATE_META[stateFilter]?.label || stateFilter}`}
                {lifecycleFilter !== "all" &&
                  ` · ${LIFECYCLE_OPTIONS.find((o) => o.value === lifecycleFilter)?.label || lifecycleFilter}`}
                {lineFilter !== "all" && ` · ${lineFilter === "none" ? "No line" : lineFilter}`}
                {categoryFilter !== "all" && ` · ${categoryFilter}`}
              </span>
              <span className="flex items-center gap-3">
                {filtersActive && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="font-semibold text-blue-700 hover:underline dark:text-blue-300"
                  >
                    Clear filters
                  </button>
                )}
                <span className="hidden sm:inline">Tip: click a PM status to open that checklist</span>
              </span>
            </div>
          </div>
        )}

        {sequenceGaps.gaps.length > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 dark:border-amber-900/50 dark:bg-amber-950/30">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-amber-900 dark:text-amber-100">
                  {sequenceGaps.gaps.length} number
                  {sequenceGaps.gaps.length === 1 ? "" : "s"} missing in sequence
                </p>
                <p className="text-xs text-amber-800/80 dark:text-amber-200/80">
                  Between {padSequenceNumber(sequenceGaps.min, sequenceGaps.width)} and{" "}
                  {padSequenceNumber(sequenceGaps.max, sequenceGaps.width)}. Click a number to search —
                  if nothing matches, it is not in MMIS yet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSortKey("name");
                  setSortDir("asc");
                  setStateFilter("all");
                }}
                className="shrink-0 text-xs font-semibold text-amber-900 underline hover:no-underline dark:text-amber-200"
              >
                Sort by sequence
              </button>
            </div>
            <div className="mt-2 flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {sequenceGaps.gaps.slice(0, 40).map((n) => {
                const token = sequenceSearchToken(n, sequenceGaps.width);
                const active = search.trim() === token;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => searchMissingNumber(n)}
                    className={`rounded-md px-2 py-1 font-mono text-xs font-semibold transition ${
                      active
                        ? "bg-amber-700 text-white"
                        : "bg-white text-amber-900 hover:bg-amber-100 dark:bg-gray-900 dark:text-amber-100 dark:hover:bg-gray-800"
                    }`}
                    title={`Search for ${token}`}
                  >
                    {padSequenceNumber(n, sequenceGaps.width)}
                  </button>
                );
              })}
              {sequenceGaps.gaps.length > 40 && (
                <span className="self-center text-xs text-amber-800 dark:text-amber-200">
                  +{sequenceGaps.gaps.length - 40} more
                </span>
              )}
            </div>
          </div>
        )}

        {savedMessage && (
          <p className="text-center text-sm font-medium text-green-700 dark:text-green-400">{savedMessage}</p>
        )}

        {error && <p className="text-center text-red-600 dark:text-red-400 text-sm">{error}</p>}

        {bulkEditing && visibleFixtures.length > 0 ? (
          <BulkDescriptorEditor
            fixtures={visibleFixtures}
            onClose={() => setBulkEditing(false)}
            onSaved={handleBulkSaved}
          />
        ) : visibleFixtures.length === 0 ? (
          <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-xl shadow p-8 text-center max-w-lg mx-auto">
            <div className="text-4xl mb-3">🔧</div>
            <p className="font-semibold text-gray-800 dark:text-gray-200 mb-2">
              {fixtures.length === 0
                ? "No fixtures found"
                : search.startsWith("_")
                  ? `No fixture matching ${search}`
                  : "No matching fixtures"}
            </p>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {fixtures.length === 0
                ? `There are no fixtures registered for ${locationLabel}.`
                : search.startsWith("_")
                  ? "This number is not registered in MMIS for this project and test area. Add it under Restock → New Fixture if it exists on the floor."
                  : "Try a different search term or status filter."}
            </p>
            {fixtures.length > 0 && filtersActive && (
              <button
                type="button"
                onClick={clearFilters}
                className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <>
            {canPausePm && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-slate-700 dark:bg-slate-900/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                      Bulk pause / resume PM
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Tap Paused to list fixtures whose PM is stopped. Check them, or resume every paused fixture in the current list together.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedIds(new Set())}
                        className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300"
                      >
                        Clear selection ({selectedIds.size})
                      </button>
                    )}
                    {pausedVisible.length > 0 && (
                      <button
                        type="button"
                        disabled={pauseBusy}
                        onClick={selectAllPaused}
                        className="rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-blue-700 dark:bg-gray-800 dark:text-blue-200"
                      >
                        Select all paused ({pausedVisible.length})
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pauseBusy || selectedPausedCount === 0}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Resume PM on ${selectedPausedCount} paused fixture${
                              selectedPausedCount === 1 ? "" : "s"
                            }? Their PM clocks will restart.`
                          )
                        ) {
                          bulkSetPause(false);
                        }
                      }}
                      className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {pauseBusy ? "Working…" : `▶ Resume selected${selectedPausedCount ? ` (${selectedPausedCount})` : ""}`}
                    </button>
                    {stateFilter === "paused" && pausedVisible.length > 0 && (
                      <button
                        type="button"
                        disabled={pauseBusy}
                        onClick={() => {
                          if (
                            window.confirm(
                              `Resume PM on all ${pausedVisible.length} paused fixture${
                                pausedVisible.length === 1 ? "" : "s"
                              } in this list? Their PM clocks will restart.`
                            )
                          ) {
                            bulkSetPause(
                              false,
                              null,
                              pausedVisible.map((fx) => fx.fixture_id)
                            );
                          }
                        }}
                        className="rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {pauseBusy ? "Working…" : `▶ Resume all paused (${pausedVisible.length})`}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pauseBusy || selectedActiveCount === 0}
                      onClick={() => setShowBulkPause(true)}
                      className="rounded-lg border border-slate-400 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-500 dark:bg-gray-800 dark:text-slate-100"
                    >
                      ⏸ Pause selected{selectedActiveCount ? ` (${selectedActiveCount})` : ""}
                    </button>
                  </div>
                </div>
                {showBulkPause && (
                  <div className="mt-3 rounded-lg border border-slate-300 bg-white p-3 dark:border-slate-600 dark:bg-gray-800">
                    <p className="mb-2 text-xs text-slate-600 dark:text-slate-300">
                      Pause PM on {selectedActiveCount} fixture{selectedActiveCount === 1 ? "" : "s"} (reason required).
                    </p>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {PAUSE_REASON_SUGGESTIONS.map((text) => (
                        <button
                          key={text}
                          type="button"
                          onClick={() => setBulkPauseReason(text)}
                          className="rounded-full border border-gray-300 px-2.5 py-0.5 text-xs text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                        >
                          {text}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={bulkPauseReason}
                      onChange={(e) => setBulkPauseReason(e.target.value)}
                      maxLength={255}
                      placeholder="Reason (required)"
                      className="mb-2 w-full rounded-lg border border-gray-300 p-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowBulkPause(false);
                          setBulkPauseReason("");
                        }}
                        className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm dark:border-gray-600"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={pauseBusy || !bulkPauseReason.trim()}
                        onClick={() => bulkSetPause(true, bulkPauseReason.trim())}
                        className="rounded-lg bg-slate-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {pauseBusy ? "Pausing…" : "Pause PM"}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <FixturePMTable
              fixtures={pageFixtures}
              pmTypes={pmTypeColumns}
              showCalibration={String(project || "").trim().toLowerCase() === "keysight" || String(testArea || "").trim() === "3070"}
              showLocation={allMode}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={handleSort}
              onOpen={openFixture}
              selectable={canPausePm}
              selectedIds={selectedIds}
              onToggleSelect={toggleSelect}
              onToggleSelectAll={toggleSelectAllPage}
            />

            <div className="flex flex-col items-center justify-between gap-2 text-sm text-gray-600 dark:text-gray-300 sm:flex-row">
              <span>
                Showing <b>{pageStart + 1}</b>–<b>{Math.min(pageStart + pageSize, visibleFixtures.length)}</b> of{" "}
                <b>{visibleFixtures.length}</b>
              </span>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs">
                  Rows
                  <select
                    value={pageSize}
                    onChange={(e) => setPageSize(Number(e.target.value))}
                    className="rounded border border-gray-300 bg-white px-1.5 py-1 text-xs dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                  >
                    {PAGE_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => setPage(currentPage - 1)}
                  disabled={currentPage <= 1}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700"
                >
                  ‹ Prev
                </button>
                <span className="text-xs">
                  Page {currentPage} of {pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setPage(currentPage + 1)}
                  disabled={currentPage >= pageCount}
                  className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-semibold hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700"
                >
                  Next ›
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
