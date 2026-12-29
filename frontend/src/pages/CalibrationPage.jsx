import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import API from "../api";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import { apiErrorMessage } from "../utils/apiError";
import { hasAdminAccess } from "../utils/auth";
import {
  CAL_SORT_OPTIONS,
  CAL_STATUS_META,
  CAL_STATUS_ORDER,
  describeCalDue,
  filterCalibrationAssets,
  formatCalDate,
  sortCalibrationAssets,
} from "../utils/calibration";
import { blobErrorMessage, openProtectedFile } from "../utils/files";
import { navigateFrom, smartBack } from "../utils/navigation";

const FIELD =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white";
const BTN_PRIMARY = "rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50";
const BTN_SECONDARY =
  "rounded-lg border border-blue-300 bg-white px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:bg-gray-800 dark:text-blue-300 dark:hover:bg-gray-700";
const EMPTY_ASSET = { asset_name: "", asset_tag: "", serial_number: "", model: "", description: "", project_name: "Keysight" };

const LABEL_SCOPES = [
  { id: "calibrated_this_month", label: "Calibrated this month" },
  { id: "calibrated_last_30", label: "Calibrated in the last 30 days" },
  { id: "due_this_month", label: "Due this month" },
];

function roleFromToken() {
  try {
    return JSON.parse(atob(localStorage.getItem("token").split(".")[1])).role;
  } catch {
    return null;
  }
}

function StatusBadge({ status }) {
  const meta = CAL_STATUS_META[status] || CAL_STATUS_META.never;
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.tone}`}>
      <span className={`h-2 w-2 rounded-full ${meta.dot}`} />
      {meta.label}
    </span>
  );
}

function ResultTag({ result }) {
  if (!result) return null;
  return <span className={`ml-2 text-xs font-semibold ${result === "passed" ? "text-green-600" : "text-red-600"}`}>{result === "passed" ? "Passed" : "Failed"}</span>;
}

export default function CalibrationPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const isAdmin = hasAdminAccess(roleFromToken());

  const [assets, setAssets] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const initialStatus = searchParams.get("status");
  const [statusFilter, setStatusFilter] = useState(CAL_STATUS_ORDER.includes(initialStatus) ? initialStatus : "all");
  const [projectFilter, setProjectFilter] = useState("");
  const [sortId, setSortId] = useState("attention");

  const [showAdd, setShowAdd] = useState(false);
  const [newAsset, setNewAsset] = useState(EMPTY_ASSET);
  const [saving, setSaving] = useState(false);

  const [showImport, setShowImport] = useState(false);
  const [importCsv, setImportCsv] = useState(null);
  const [importFiles, setImportFiles] = useState([]);
  const [importBusy, setImportBusy] = useState(false);
  const [importMessage, setImportMessage] = useState("");

  const [labelMenu, setLabelMenu] = useState(false);
  const [labelBusy, setLabelBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const labelRef = useRef(null);

  const load = async () => {
    setError("");
    try {
      const [list, sum] = await Promise.all([API.get("/calibration/assets"), API.get("/calibration/summary")]);
      setAssets(list.data || []);
      setSummary(sum.data || null);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load calibration data."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!labelMenu) return undefined;
    const close = (e) => labelRef.current && !labelRef.current.contains(e.target) && setLabelMenu(false);
    const esc = (e) => e.key === "Escape" && setLabelMenu(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [labelMenu]);

  const projects = useMemo(() => [...new Set(assets.map((a) => a.project_name).filter(Boolean))].sort(), [assets]);
  const visible = useMemo(
    () => sortCalibrationAssets(filterCalibrationAssets(assets, { search, status: statusFilter, project: projectFilter }), sortId),
    [assets, search, statusFilter, projectFilter, sortId]
  );
  const filtersActive = Boolean(search.trim() || projectFilter || statusFilter !== "all");

  const printLabels = async (params, description) => {
    setLabelMenu(false);
    setLabelBusy(true);
    setNotice("");
    setError("");
    try {
      await openProtectedFile("/calibration/labels", params);
    } catch (err) {
      setError(await blobErrorMessage(err, `Could not create the labels (${description}).`));
    } finally {
      setLabelBusy(false);
    }
  };

  const createAsset = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await API.post("/calibration/assets", newAsset);
      setShowAdd(false);
      setNewAsset(EMPTY_ASSET);
      navigateFrom(navigate, location, `/dashboard/calibration/${res.data.asset_id}`);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not add asset."));
    } finally {
      setSaving(false);
    }
  };

  const runImport = async (e) => {
    e.preventDefault();
    if (!importCsv) return;
    setImportBusy(true);
    setImportMessage("");
    try {
      const body = new FormData();
      body.append("csv_file", importCsv);
      importFiles.forEach((f) => body.append("files", f));
      const res = await API.post("/calibration/import", body, { headers: { "Content-Type": "multipart/form-data" } });
      const d = res.data || {};
      const sample = (d.errors || []).slice(0, 3).map((x) => `Row ${x.row}: ${x.error}`).join(" · ");
      setImportMessage(`${d.message || "Import complete."}${sample ? ` ${sample}` : ""}`);
      setImportCsv(null);
      setImportFiles([]);
      await load();
    } catch (err) {
      setImportMessage(apiErrorMessage(err, "Import failed."));
    } finally {
      setImportBusy(false);
    }
  };

  const openAsset = (a) => navigateFrom(navigate, location, `/dashboard/calibration/${a.asset_id}`);
  const back = () => smartBack(navigate, location);

  if (loading) return <PageLoadingState title="Calibration" onBack={back} message="Loading calibration…" />;

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />
      <PageHeaderWithBack title="Calibration" onBack={back} />

      <div className="mx-auto max-w-6xl space-y-4 px-3 pb-8 sm:px-6">
        <p className="text-center text-sm text-gray-600 dark:text-gray-400">
          Calibration every 6 months · pass / fail · vendor or internal · full history kept. Every Keysight system is listed here automatically.
        </p>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
            <span>{error}</span>
            <button type="button" onClick={load} className="font-semibold underline">Try again</button>
          </div>
        )}
        {notice && <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-200">{notice}</p>}

        {summary && summary.total > 0 && (
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => setStatusFilter("all")} aria-pressed={statusFilter === "all"}
              className={`rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-800 shadow-sm dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-200 ${statusFilter === "all" ? "ring-2 ring-blue-600" : ""}`}>
              All <span className="ml-1 rounded-full bg-white/70 px-1.5 text-xs dark:bg-black/20">{summary.total}</span>
            </button>
            {CAL_STATUS_ORDER.filter((s) => summary[s] > 0).map((s) => (
              <button key={s} type="button" onClick={() => setStatusFilter(statusFilter === s ? "all" : s)} aria-pressed={statusFilter === s}
                className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold shadow-sm ${CAL_STATUS_META[s].tone} ${statusFilter === s ? "ring-2 ring-blue-600" : ""}`}>
                <span className={`h-2 w-2 rounded-full ${CAL_STATUS_META[s].dot}`} />
                {CAL_STATUS_META[s].label}
                <span className="rounded-full bg-white/70 px-1.5 text-xs dark:bg-black/20">{summary[s]}</span>
              </button>
            ))}
          </div>
        )}

        <div className="space-y-2 rounded-xl border bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search asset, tag, serial, model…" aria-label="Search calibration assets" className={`${FIELD} sm:flex-1`} />
            {projects.length > 1 && (
              <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} aria-label="Filter by project" className={`${FIELD} sm:w-44`}>
                <option value="">All projects</option>
                {projects.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            )}
            <select value={sortId} onChange={(e) => setSortId(e.target.value)} aria-label="Sort assets" className={`${FIELD} sm:w-52`}>
              {CAL_SORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative" ref={labelRef}>
              <button type="button" disabled={labelBusy || assets.length === 0} onClick={() => setLabelMenu((v) => !v)} aria-expanded={labelMenu} aria-haspopup="menu" className={BTN_SECONDARY}>
                {labelBusy ? "Preparing labels…" : "Print labels ▾"}
              </button>
              {labelMenu && (
                <div role="menu" className="absolute left-0 z-30 mt-1 w-64 overflow-hidden rounded-xl border bg-white py-1 shadow-xl dark:border-gray-600 dark:bg-gray-800">
                  {LABEL_SCOPES.map((s) => (
                    <button key={s.id} role="menuitem" type="button" onClick={() => printLabels({ scope: s.id }, s.label)} className="block w-full px-4 py-2 text-left text-sm text-gray-800 hover:bg-blue-50 dark:text-gray-100 dark:hover:bg-gray-700">{s.label}</button>
                  ))}
                  <button role="menuitem" type="button" disabled={visible.length === 0} onClick={() => printLabels({ asset_ids: visible.map((a) => a.asset_id).join(",") }, "shown in the list")} className="block w-full border-t px-4 py-2 text-left text-sm text-gray-800 hover:bg-blue-50 disabled:opacity-40 dark:border-gray-700 dark:text-gray-100 dark:hover:bg-gray-700">
                    Everything shown below ({visible.length})
                  </button>
                </div>
              )}
            </div>
            {isAdmin && (
              <>
                <button type="button" onClick={() => { setShowAdd((v) => !v); setShowImport(false); }} className={BTN_PRIMARY}>+ Add asset</button>
                <button type="button" onClick={() => { setShowImport((v) => !v); setShowAdd(false); }} className={BTN_SECONDARY}>Import history</button>
              </>
            )}
            {filtersActive && (
              <button type="button" onClick={() => { setSearch(""); setProjectFilter(""); setStatusFilter("all"); }} className="ml-auto text-sm font-semibold text-blue-700 underline dark:text-blue-300">Clear filters</button>
            )}
          </div>
        </div>

        {isAdmin && showAdd && (
          <form onSubmit={createAsset} className="grid gap-3 rounded-xl border bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:grid-cols-2">
            <input required className={FIELD} placeholder="Asset name (e.g. Keysight_3070_01)" value={newAsset.asset_name} onChange={(e) => setNewAsset({ ...newAsset, asset_name: e.target.value })} />
            <input className={FIELD} placeholder="Asset tag" value={newAsset.asset_tag} onChange={(e) => setNewAsset({ ...newAsset, asset_tag: e.target.value })} />
            <input className={FIELD} placeholder="Serial number" value={newAsset.serial_number} onChange={(e) => setNewAsset({ ...newAsset, serial_number: e.target.value })} />
            <input className={FIELD} placeholder="Model" value={newAsset.model} onChange={(e) => setNewAsset({ ...newAsset, model: e.target.value })} />
            <input className={FIELD} placeholder="Description (e.g. Keysight 3070)" value={newAsset.description} onChange={(e) => setNewAsset({ ...newAsset, description: e.target.value })} />
            <input className={FIELD} placeholder="Project" value={newAsset.project_name} onChange={(e) => setNewAsset({ ...newAsset, project_name: e.target.value })} />
            <div className="flex justify-end gap-2 sm:col-span-2">
              <button type="button" onClick={() => setShowAdd(false)} className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600 dark:text-gray-200">Cancel</button>
              <button type="submit" disabled={saving} className={BTN_PRIMARY}>{saving ? "Saving…" : "Add asset"}</button>
            </div>
          </form>
        )}

        {isAdmin && showImport && (
          <form onSubmit={runImport} className="space-y-3 rounded-xl border bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              Upload the calibration history export (CSV) and the certificate / txt files it references. Existing records are never overwritten — duplicates are skipped.
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Columns: Asset Name (e.g. “KEYSIGHT 3070 28” — matches Keysight_3070_28), Asset Tag, Serial Number, Model, Description, Calibration Date, Result, Performed By, Vendor, Technician, Certificate Number, Notes, Reference, Next Due (optional — otherwise end of month, 6 months later), Files (file names separated by “;”).
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold text-gray-700 dark:text-gray-300">CSV file
                <input required type="file" accept=".csv,text/csv" onChange={(e) => setImportCsv(e.target.files?.[0] || null)} className="mt-1 block w-full text-sm" />
              </label>
              <label className="text-sm font-semibold text-gray-700 dark:text-gray-300">Attached files (optional, multiple)
                <input type="file" multiple onChange={(e) => setImportFiles([...(e.target.files || [])])} className="mt-1 block w-full text-sm" />
              </label>
            </div>
            <div className="flex items-center justify-end gap-2">
              {importFiles.length > 0 && <span className="text-xs text-gray-500">{importFiles.length} file(s) selected</span>}
              <button type="submit" disabled={importBusy || !importCsv} className={BTN_PRIMARY}>{importBusy ? "Importing…" : "Import"}</button>
            </div>
            {importMessage && <p className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100">{importMessage}</p>}
          </form>
        )}

        {assets.length === 0 ? (
          <div className="rounded-xl border border-dashed bg-white p-8 text-center dark:border-gray-600 dark:bg-gray-800">
            <p className="text-base font-semibold text-gray-800 dark:text-gray-100">No calibration assets yet</p>
            <p className="mx-auto mt-1 max-w-md text-sm text-gray-500 dark:text-gray-400">
              {isAdmin
                ? "Bring over your calibration history, or add the first system by hand. Every calibration, certificate and file is kept."
                : "An admin needs to add the systems or import the calibration history first."}
            </p>
            {isAdmin && (
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => { setShowImport(true); setShowAdd(false); }} className={BTN_PRIMARY}>Import history</button>
                <button type="button" onClick={() => { setShowAdd(true); setShowImport(false); }} className={BTN_SECONDARY}>Add an asset</button>
              </div>
            )}
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-xl border bg-white p-8 text-center dark:border-gray-700 dark:bg-gray-800">
            <p className="text-sm text-gray-600 dark:text-gray-300">No assets match your filters.</p>
            <button type="button" onClick={() => { setSearch(""); setProjectFilter(""); setStatusFilter("all"); }} className="mt-2 text-sm font-semibold text-blue-700 underline dark:text-blue-300">Clear filters</button>
          </div>
        ) : (
          <>
            {/* Phones and tablets: one card per asset */}
            <ul className="space-y-2 md:hidden">
              {visible.map((a) => (
                <li key={a.asset_id}>
                  <button type="button" onClick={() => openAsset(a)} className="w-full rounded-xl border bg-white p-3 text-left shadow-sm active:bg-blue-50 dark:border-gray-700 dark:bg-gray-800 dark:active:bg-gray-700">
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 break-words text-base font-bold text-gray-900 dark:text-gray-100">{a.asset_name}</p>
                      <StatusBadge status={a.status} />
                    </div>
                    <p className="mt-0.5 break-words text-xs text-gray-500 dark:text-gray-400">{[a.model, a.serial_number && `S/N ${a.serial_number}`, a.project_name].filter(Boolean).join(" · ") || "—"}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-gray-500 dark:text-gray-400">Last calibrated</dt>
                        <dd className="font-medium text-gray-800 dark:text-gray-100">{formatCalDate(a.last_calibration_date)}<ResultTag result={a.last_result} /></dd>
                      </div>
                      <div>
                        <dt className="text-gray-500 dark:text-gray-400">Next due</dt>
                        <dd className="font-medium text-gray-800 dark:text-gray-100">{formatCalDate(a.next_due_date)}<span className="block text-gray-500 dark:text-gray-400">{describeCalDue(a.days_until_due)}</span></dd>
                      </div>
                    </dl>
                  </button>
                </li>
              ))}
            </ul>

            <div className="hidden overflow-hidden rounded-xl border bg-white shadow-sm dark:border-gray-700 dark:bg-gray-800 md:block">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500 dark:bg-gray-700 dark:text-gray-300">
                    <th className="p-3">Asset</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Last calibrated</th>
                    <th className="p-3">Next due</th>
                    <th className="p-3">Last by</th>
                    <th className="p-3"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((a) => (
                    <tr key={a.asset_id} className="border-t hover:bg-blue-50/40 dark:border-gray-700 dark:hover:bg-gray-700/40">
                      <td className="p-3">
                        <p className="font-semibold text-gray-900 dark:text-gray-100">{a.asset_name}</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{[a.model, a.serial_number && `S/N ${a.serial_number}`, a.project_name].filter(Boolean).join(" · ") || "—"}</p>
                      </td>
                      <td className="p-3"><StatusBadge status={a.status} /></td>
                      <td className="p-3 text-gray-700 dark:text-gray-200">{formatCalDate(a.last_calibration_date)}<ResultTag result={a.last_result} /></td>
                      <td className="p-3 text-gray-700 dark:text-gray-200">
                        {formatCalDate(a.next_due_date)}
                        <p className="text-xs text-gray-500 dark:text-gray-400">{describeCalDue(a.days_until_due)}</p>
                      </td>
                      <td className="p-3 capitalize text-gray-700 dark:text-gray-200">{a.last_performed_by || "—"}</td>
                      <td className="p-3 text-right">
                        <button type="button" onClick={() => openAsset(a)} className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700">Open</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-center text-xs text-gray-500 dark:text-gray-400">Showing {visible.length} of {assets.length} assets</p>
          </>
        )}
      </div>
    </div>
  );
}
