import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { backToParent, navigateFrom } from "../utils/navigation";
import API from "../api";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import PMChecklistForm from "../components/maintenance/PMChecklistForm";
import PMHistory from "../components/maintenance/PMHistory";
import SparePartsHistory from "../components/maintenance/SparePartsHistory";
import FixtureDetailsPanel from "../components/maintenance/FixtureDetailsPanel";
import { formatDate } from "../components/maintenance/formatDate";
import { pmTypeLabel } from "../components/maintenance/pmTypes";
import { PM_STATE_RANK, describeDue } from "../components/maintenance/pmStatus";
import PMStatusBadge from "../components/maintenance/PMStatusBadge";
import PMPauseControl from "../components/maintenance/PMPauseControl";
import {
  holdReasonLabel,
  isOnHold,
  lifecycleBadgeClass,
  lifecycleLabel,
} from "../utils/fixtureLifecycle";
import PMIssuesList from "../components/maintenance/PMIssuesList";
import PMAssignmentCard from "../components/maintenance/PMAssignmentCard";
import { FIXTURE_MAINTENANCE_TITLE, MAINTENANCE_PROJECTS_URL, fixtureListUrl, testAreaUrl } from "../components/maintenance/links";
import { projectRequiresTestArea } from "../utils/inventoryRules";
import { isViewerUser, isAdminUser } from "../utils/auth";
import { useNotifications } from "../contexts/NotificationContext";
import { isKeysightFixture, matchCalibrationAsset } from "../utils/keysight";
import { CAL_STATUS_META, describeCalDue, formatCalDate } from "../utils/calibration";
import { apiErrorMessage } from "../utils/apiError";

const NEXT_ACTION_TONE = {
  overdue: "border-red-300 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200",
  due_soon: "border-yellow-300 bg-yellow-50 text-yellow-900 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-200",
  never: "border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-100",
};

function FixtureCalibrationPanel({ fixture, onOpen }) {
  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const canCreate = isAdminUser();

  const load = useCallback(async () => {
    if (!fixture) return;
    setLoading(true);
    setError("");
    try {
      // Load the whole Keysight list. A name search can miss "KEYSIGHT 3070 31"
      // when the fixture is Keysight_3070_31, and a shared line tag must not pick another system.
      const res = await API.get("/calibration/assets", { params: { project: "Keysight" } });
      setAsset(matchCalibrationAsset(fixture, res.data || []));
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load calibration."));
      setAsset(null);
    } finally {
      setLoading(false);
    }
  }, [fixture]);

  useEffect(() => {
    load();
  }, [load]);

  const createFromFixture = async () => {
    if (!fixture || creating) return;
    setCreating(true);
    setError("");
    try {
      const res = await API.post("/calibration/assets", {
        asset_name: fixture.fixture_name,
        asset_tag: fixture.asset_tag || "",
        serial_number: fixture.fixture_serial_number || "",
        manufacturer: fixture.manufacturer || "Keysight",
        project_name: "Keysight",
        description: "Keysight 3070",
        location: fixture.production_line || "",
      });
      setAsset(res.data);
      onOpen?.(res.data);
    } catch (err) {
      if (err?.response?.status === 409) {
        await load();
        setError("A calibration asset with this name already exists — refresh and open it.");
      } else {
        setError(apiErrorMessage(err, "Could not add this fixture to Calibration."));
      }
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">Loading calibration…</p>;
  }

  if (asset) {
    const meta = CAL_STATUS_META[asset.status] || CAL_STATUS_META.never;
    return (
      <div className="space-y-4">
        <p className="text-sm text-gray-600 dark:text-gray-300">
          Calibration is the 6-month cycle for this Keysight system. Monthly PM is still available on its own tab.
        </p>
        <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-base font-semibold text-gray-900 dark:text-gray-100">{asset.asset_name}</p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                {[asset.serial_number && `S/N ${asset.serial_number}`, asset.asset_tag && `Tag ${asset.asset_tag}`]
                  .filter(Boolean)
                  .join(" · ") || "No serial / tag on file"}
              </p>
            </div>
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.tone}`}>{meta.label}</span>
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs text-gray-500 dark:text-gray-400">Last calibrated</dt>
              <dd className="font-medium text-gray-800 dark:text-gray-200">{formatCalDate(asset.last_calibration_date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500 dark:text-gray-400">Next due</dt>
              <dd className="font-medium text-gray-800 dark:text-gray-200">{formatCalDate(asset.next_due_date)}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500 dark:text-gray-400">Due</dt>
              <dd className="font-medium text-gray-800 dark:text-gray-200">{describeCalDue(asset.days_until_due)}</dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500 dark:text-gray-400">Result</dt>
              <dd className="font-medium capitalize text-gray-800 dark:text-gray-200">{asset.last_result || "—"}</dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() => onOpen?.(asset)}
            className="mt-4 rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Open calibration record
          </button>
        </div>
        {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-3 py-2">
      <p className="text-sm text-gray-600 dark:text-gray-300">
        No calibration asset is linked to <span className="font-semibold">{fixture.fixture_name}</span> yet.
        Monthly PM can still be recorded on the Monthly PM tab.
      </p>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {canCreate && (
          <button
            type="button"
            onClick={createFromFixture}
            disabled={creating}
            className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {creating ? "Adding…" : "Add to Calibration"}
          </button>
        )}
      </div>
    </div>
  );
}

function PMStatusCard({ title, entry, onStart }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{title}</p>
        <PMStatusBadge state={entry?.state || "never"} label={describeDue(entry)} />
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-gray-500 dark:text-gray-400">Last done</dt>
        <dd className="text-gray-800 dark:text-gray-200">
          {formatDate(entry?.last_performed_at)}
          {entry?.covered_by && (
            <span className="ml-1 text-gray-500 dark:text-gray-400">(via {pmTypeLabel(entry.covered_by)})</span>
          )}
          {entry?.last_result === "failed" && (
            <span className="ml-1 font-semibold text-red-600 dark:text-red-400">(failed tasks)</span>
          )}
        </dd>
        <dt className="text-gray-500 dark:text-gray-400">Name</dt>
        <dd className="truncate text-gray-800 dark:text-gray-200">{entry?.last_performed_by || "—"}</dd>
        <dt className="text-gray-500 dark:text-gray-400">Next due</dt>
        <dd className="text-gray-800 dark:text-gray-200">{formatDate(entry?.next_due_at)}</dd>
      </dl>
      {onStart && (
        <button
          type="button"
          onClick={onStart}
          className="mt-3 w-full rounded-md bg-blue-600 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600"
        >
          Record {title}
        </button>
      )}
    </div>
  );
}

export default function MaintenanceFixtureDetailPage() {
  const { fixture_id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const project = params.get("project");
  const testArea = params.get("test_area");
  const { addNotification } = useNotifications();

  const [fixture, setFixture] = useState(null);
  const [pmStatus, setPmStatus] = useState(null);
  const [pmRecords, setPmRecords] = useState([]);
  const [spareParts, setSpareParts] = useState([]);
  const [openIssues, setOpenIssues] = useState([]);
  const [fixtureTickets, setFixtureTickets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const viewOnly = isViewerUser();
  const keysight = isKeysightFixture(fixture);

  // Keysight keeps both: Monthly PM (checklist) and Calibration (6-month cycle).
  const pmTypes = pmStatus?.pm_types || [];
  const recordableTypes = pmStatus?.recordable_pm_types || pmTypes;
  const optionalWeekly = recordableTypes.includes("weekly") && !pmTypes.includes("weekly");
  const tabs = [
    { id: "details", label: "Details" },
    ...recordableTypes.map((type) => ({
      id: type,
      label: type === "weekly" ? "Weekly PM (optional)" : pmTypeLabel(type),
    })),
    ...(keysight ? [{ id: "calibration", label: "Calibration" }] : []),
    { id: "history", label: `PM History (${pmRecords.length})` },
    { id: "spare-parts", label: `Spare Parts (${spareParts.length})` },
  ];
  const requestedTab = params.get("tab") || "details";
  const activeTab = tabs.some((t) => t.id === requestedTab) ? requestedTab : "details";
  const nextAction = pmTypes
    .map((type) => ({ type, entry: pmStatus?.status?.[type] }))
    .filter((item) => ["overdue", "due_soon", "never"].includes(item.entry?.state))
    .sort((a, b) => (PM_STATE_RANK[a.entry.state] ?? 9) - (PM_STATE_RANK[b.entry.state] ?? 9))[0];

  const setActiveTab = (tab) => {
    const next = new URLSearchParams(params);
    next.set("tab", tab);
    setParams(next, { replace: true, state: location.state }); // keep "came from" so Back still works
  };

  const loadHistory = useCallback(() => {
    return Promise.all([
      API.get(`/maintenance/fixtures/${fixture_id}/pm-status`),
      API.get(`/maintenance/fixtures/${fixture_id}/pm-records`),
      API.get(`/maintenance/fixtures/${fixture_id}/spare-parts`),
      API.get("/maintenance/issues", { params: { fixture_id, status: "open" } }).catch(() => ({ data: [] })),
      API.get("/tickets/", { params: { fixture_id } }).catch(() => ({ data: [] })),
    ]).then(([statusRes, recordsRes, partsRes, issuesRes, ticketsRes]) => {
      setPmStatus(statusRes.data);
      setPmRecords(recordsRes.data || []);
      setSpareParts(partsRes.data || []);
      setOpenIssues(issuesRes.data || []);
      setFixtureTickets(
        (ticketsRes.data || []).filter((ticket) => ticket.status === "open" || ticket.status === "in_progress")
      );
    });
  }, [fixture_id]);

  const refresh = async () => {
    try {
      await loadHistory();
    } catch (err) {
      console.error("Error refreshing PM data:", err);
    }
  };

  useEffect(() => {
    if (!fixture_id) return;

    setLoading(true);
    setError("");
    API.get(`/fixtures/${fixture_id}`)
      .then((res) => {
        setFixture(res.data);
        return loadHistory();
      })
      .catch((err) => {
        console.error("Error loading fixture:", err);
        setError(err?.response?.status === 404 ? "Fixture not found." : "Failed to load fixture details.");
      })
      .finally(() => setLoading(false));
  }, [fixture_id, loadHistory]);

  const handleBack = () => {
    // Back goes to where the person came from (PM To-do, My PMs, a report…); the work list is the fallback.
    backToParent(navigate, location, project ? fixtureListUrl(project, testArea) : MAINTENANCE_PROJECTS_URL);
  };

  const handleRequestPart = () => {
    const query = new URLSearchParams();
    query.set("project", fixture.project_name || project || "");
    const area = fixture.test_area || testArea;
    if (area) query.set("test_area", area);
    query.set("fixture_id", String(fixture.fixture_id));
    query.set("from", "maintenance");
    navigate(`/dashboard/request/search?${query.toString()}`);
  };

  const handlePMSaved = async (record) => {
    addNotification(`${pmTypeLabel(record.pm_type)} recorded for ${fixture.fixture_name} (${record.overall_result.toUpperCase()}).`);
    await refresh();
    setActiveTab("history");
  };

  const handleRecordChanged = async () => {
    addNotification(`PM record updated for ${fixture.fixture_name}.`);
    await refresh();
  };

  const handlePauseChanged = async (paused) => {
    addNotification(`PM ${paused ? "paused" : "resumed"} for ${fixture.fixture_name}.`);
    await refresh();
  };

  if (loading) {
    return <PageLoadingState title={FIXTURE_MAINTENANCE_TITLE} onBack={handleBack} message="Loading fixture details..." />;
  }

  if (error || !fixture) {
    return (
      <div className="min-h-screen bg-transparent transition-colors">
        <PageHeaderWithBack title={FIXTURE_MAINTENANCE_TITLE} onBack={handleBack} />
        <p className="mt-10 text-center text-red-600 dark:text-red-400">{error || "Fixture not found."}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <PageHeaderWithBack title={FIXTURE_MAINTENANCE_TITLE} onBack={handleBack} />

      <nav className="mb-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 text-sm text-gray-600 dark:text-gray-300">
        <button
          type="button"
          onClick={() => navigate(projectRequiresTestArea(fixture.project_name || project) ? testAreaUrl(fixture.project_name || project) : fixtureListUrl(fixture.project_name || project))}
          className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
        >
          {fixture.project_name || project}
        </button>
        {(fixture.test_area || testArea) && projectRequiresTestArea(fixture.project_name || project) && (
          <>
            <span aria-hidden="true">/</span>
            <button
              type="button"
              onClick={() => navigate(fixtureListUrl(fixture.project_name || project, fixture.test_area || testArea))}
              className="font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              {fixture.test_area || testArea}
            </button>
          </>
        )}
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-gray-800 dark:text-gray-100">{fixture.fixture_name}</span>
      </nav>

      <div className="mx-auto max-w-5xl space-y-3 px-2 pb-6">
        <div className="flex flex-col gap-2 rounded-xl border border-gray-200 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="truncate text-base font-semibold text-gray-800 dark:text-gray-100">{fixture.fixture_name}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {fixture.project_name} · {fixture.test_area} · Asset {fixture.asset_tag || "—"} · Serial{" "}
              {fixture.fixture_serial_number || "—"}
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <span
                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${lifecycleBadgeClass(
                  fixture.lifecycle_status
                )}`}
              >
                {lifecycleLabel(fixture.lifecycle_status)}
                {isOnHold(fixture.lifecycle_status) && fixture.hold_reason
                  ? ` · ${holdReasonLabel(fixture.hold_reason)}`
                  : ""}
              </span>
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800 dark:bg-blue-900/40 dark:text-blue-200">
                {fixture.production_line || "Line not set"}
              </span>
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-300">
                {fixture.manufacturer || "Manufacturer not set"}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                window.open(
                  `/dashboard/tickets?fixture=${fixture.fixture_id}&new=1`,
                  "_blank",
                  "noopener,noreferrer"
                )
              }
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-blue-700"
            >
              Open ticket
            </button>
            {!viewOnly && (
              <button
                type="button"
                onClick={handleRequestPart}
                className="rounded-lg bg-green-600 px-4 py-2 text-sm font-semibold text-white shadow hover:bg-green-700 dark:bg-green-700 dark:hover:bg-green-600"
              >
                Request spare part
              </button>
            )}
          </div>
        </div>

        {fixtureTickets.length > 0 && (
          <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <p className="text-xs font-semibold uppercase text-gray-500">Open tickets</p>
            <div className="mt-2 space-y-1">
              {fixtureTickets.map((ticket) => (
                <button
                  key={ticket.ticket_id}
                  type="button"
                  onClick={() =>
                    window.open(`/dashboard/tickets?ticket=${ticket.ticket_id}`, "_blank", "noopener,noreferrer")
                  }
                  className="block w-full rounded-lg px-2 py-1.5 text-left text-sm hover:bg-blue-50 dark:hover:bg-gray-700"
                >
                  <span className="font-semibold text-blue-700 dark:text-blue-300">T-{ticket.ticket_id}</span>
                  <span className="text-gray-700 dark:text-gray-200"> · {ticket.title}</span>
                  <span className="text-xs text-gray-400"> · {ticket.status.replace("_", " ")}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {nextAction && !viewOnly && activeTab !== nextAction.type && (
          <div
            className={`flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between ${NEXT_ACTION_TONE[nextAction.entry.state]}`}
          >
            <p className="text-sm font-semibold">
              {pmTypeLabel(nextAction.type)} · {describeDue(nextAction.entry)}
            </p>
            <button
              type="button"
              onClick={() => setActiveTab(nextAction.type)}
              className="shrink-0 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Record {pmTypeLabel(nextAction.type)}
            </button>
          </div>
        )}

        <PMAssignmentCard status={pmStatus} />

        <PMPauseControl
          fixtureId={fixture.fixture_id}
          status={pmStatus}
          canPause={!viewOnly}
          onChanged={handlePauseChanged}
        />

        {openIssues.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-orange-300 bg-white shadow-sm dark:border-orange-800 dark:bg-gray-800">
            <div className="border-b border-orange-200 bg-orange-50 px-4 py-2.5 dark:border-orange-800 dark:bg-orange-900/20">
              <p className="text-sm font-bold text-orange-800 dark:text-orange-200">
                ⚠ {openIssues.length} open issue{openIssues.length === 1 ? "" : "s"} from failed PM tasks
              </p>
              <p className="text-xs text-orange-700 dark:text-orange-300">
                Mark each one fixed when it&apos;s repaired. It also closes automatically when the task passes in a later PM.
              </p>
            </div>
            <PMIssuesList
              issues={openIssues}
              onResolved={(issue) => {
                setOpenIssues((prev) => prev.filter((i) => i.issue_id !== issue.issue_id));
                addNotification(`Issue fixed on ${fixture.fixture_name}: ${issue.task}`);
              }}
            />
          </div>
        )}

        {keysight && (
          <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-100">
            Keysight / 3070: use <button type="button" onClick={() => setActiveTab("monthly")} className="font-semibold underline">Monthly PM</button> for the i3070 checklist, and{" "}
            <button type="button" onClick={() => setActiveTab("calibration")} className="font-semibold underline">Calibration</button> for the 6-month calibration cycle.
          </p>
        )}
        {pmTypes.length > 0 ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {pmTypes.map((type) => (
              <PMStatusCard
                key={type}
                title={pmTypeLabel(type)}
                entry={pmStatus.status[type]}
                onStart={viewOnly ? null : () => setActiveTab(type)}
              />
            ))}
            {optionalWeekly && (
              <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">Weekly PM</p>
                <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
                  Optional. Weekly does not count as overdue. Biweekly and monthly are the required schedule.
                </p>
                {!viewOnly && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("weekly")}
                    className="mt-3 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    Record Weekly PM
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">
            Required PMs are FBT biweekly, BSI biweekly and monthly, ICT monthly, and Keysight monthly. Weekly PM can still be recorded and does not count as overdue.
          </p>
        )}

        <div className="rounded-xl border border-gray-200 bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <div className="flex overflow-x-auto border-b border-gray-200 dark:border-gray-700">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                  activeTab === tab.id
                    ? "border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300"
                    : "border-transparent text-gray-600 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-4">
            {activeTab === "details" && (
              <FixtureDetailsPanel
                fixture={fixture}
                onUpdated={(updated) => {
                  setFixture(updated);
                  addNotification(`Updated fixture info for ${updated.fixture_name}.`);
                }}
              />
            )}
            {activeTab === "calibration" && keysight && (
              <FixtureCalibrationPanel
                fixture={fixture}
                onOpen={(asset) => {
                  // Stay in the Keysight fixture workflow; open the asset page only when one exists.
                  if (asset?.asset_id) {
                    navigateFrom(navigate, location, `/dashboard/calibration/${asset.asset_id}`);
                  }
                }}
              />
            )}
            {recordableTypes.includes(activeTab) && viewOnly && (
              <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
                👁 You have view-only access, so you can&apos;t record PMs. The status is shown above and past PMs are in
                PM History.
              </p>
            )}
            {recordableTypes.includes(activeTab) && !viewOnly && (
              <PMChecklistForm
                key={activeTab}
                fixture={{
                  ...fixture,
                  test_area: fixture.test_area || testArea || undefined,
                }}
                pmType={activeTab}
                lastEntry={pmStatus?.status?.[activeTab]}
                onSaved={handlePMSaved}
              />
            )}
            {activeTab === "history" && (
              <PMHistory records={pmRecords} fixture={fixture} onChanged={handleRecordChanged} />
            )}
            {activeTab === "spare-parts" && <SparePartsHistory entries={spareParts} />}
          </div>
        </div>
      </div>
    </div>
  );
}
