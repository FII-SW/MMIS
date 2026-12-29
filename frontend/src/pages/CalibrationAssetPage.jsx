import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import API from "../api";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import { apiErrorMessage } from "../utils/apiError";
import { hasAdminAccess, isViewerUser } from "../utils/auth";
import { CAL_STATUS_META, describeCalDue, formatCalDate, todayIso } from "../utils/calibration";
import { calibrationNamesMatch } from "../utils/keysight";
import { blobErrorMessage, openProtectedFile } from "../utils/files";
import { smartBack } from "../utils/navigation";

const EMPTY_FORM = { calibration_date: todayIso(), result: "passed", performed_by: "vendor", vendor_name: "", certificate_number: "", next_due_date: "", technician: "", notes: "" };

const FIELD =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white";
const LABEL = "mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400";

const FILE_KIND_LABEL = {
  system_txt: "System txt",
  certificate: "Vendor certificate",
  generated_certificate: "MMIS certificate",
  other: "File",
};

function tokenRole() {
  try {
    return JSON.parse(atob(localStorage.getItem("token").split(".")[1])).role;
  } catch {
    return null;
  }
}

function RecordCard({ record, canEdit, canDelete, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState(record.calibration_date);
  const [result, setResult] = useState(record.result);
  const [notes, setNotes] = useState(record.notes || "");
  const [dueDate, setDueDate] = useState(record.next_due_date);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const dateMoved = record.received_date && record.received_date !== record.calibration_date;

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const payload = { calibration_date: date, result, notes };
      // Only pin the due date when it was edited by hand; otherwise it follows the calibration date.
      if (dueDate && dueDate !== record.next_due_date) payload.next_due_date = dueDate;
      await API.patch(`/calibration/records/${record.record_id}`, payload);
      setEditing(false);
      await onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not save changes."));
    } finally {
      setBusy(false);
    }
  };

  const addFiles = async (event) => {
    const picked = [...(event.target.files || [])];
    event.target.value = "";
    if (!picked.length) return;
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      picked.forEach((f) => body.append("files", f));
      await API.post(`/calibration/records/${record.record_id}/files`, body, { headers: { "Content-Type": "multipart/form-data" } });
      await onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not upload files."));
    } finally {
      setBusy(false);
    }
  };

  const removeFile = async (file) => {
    if (!window.confirm(`Remove ${file.filename}?`)) return;
    try {
      await API.delete(`/calibration/files/${file.file_id}`);
      await onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not remove file."));
    }
  };

  const printLabel = async () => {
    setError("");
    try {
      await openProtectedFile(`/calibration/records/${record.record_id}/label`);
    } catch (err) {
      setError(await blobErrorMessage(err, "Could not create the label."));
    }
  };

  const openFile = async (file) => {
    setError("");
    try {
      await openProtectedFile(file.url);
    } catch (err) {
      setError(await blobErrorMessage(err, "Could not open this file."));
    }
  };

  const removeRecord = async () => {
    if (!window.confirm("Delete this calibration record and its files?")) return;
    try {
      await API.delete(`/calibration/records/${record.record_id}`);
      await onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not delete record."));
    }
  };

  return (
    <li className="rounded-xl border bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex flex-wrap items-center gap-2 text-base font-bold text-gray-900 dark:text-gray-100">
            {formatCalDate(record.calibration_date)}
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${record.result === "passed" ? "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300" : "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300"}`}>
              {record.result === "passed" ? "PASSED" : "FAILED"}
            </span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold capitalize text-slate-700 dark:bg-slate-700 dark:text-slate-200">
              {record.performed_by}{record.vendor_name ? ` · ${record.vendor_name}` : ""}
            </span>
            {record.source === "indysoft" && (
              <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-semibold text-violet-800 dark:bg-violet-900/40 dark:text-violet-200">Imported{record.indysoft_ref ? ` #${record.indysoft_ref}` : ""}</span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
            Next due {formatCalDate(record.next_due_date)}
            {record.certificate_number ? ` · Cert ${record.certificate_number}` : ""}
            {record.technician ? ` · ${record.technician}` : ""}
            {dateMoved ? ` · paperwork received ${formatCalDate(record.received_date)}` : ""}
          </p>
        </div>
        {(
          <div className="flex gap-2">
            <button type="button" onClick={printLabel} className="rounded-md border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200">Print label</button>
            {canEdit && !editing && (
              <button type="button" onClick={() => setEditing(true)} className="rounded-md border border-blue-300 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300">Edit / change date</button>
            )}
            {canDelete && (
              <button type="button" onClick={removeRecord} className="rounded-md border border-red-300 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-300">Delete</button>
            )}
          </div>
        )}
      </div>

      {record.notes && !editing && <p className="mt-2 whitespace-pre-line text-sm text-gray-700 dark:text-gray-300">{record.notes}</p>}

      {editing && (
        <div className="mt-3 grid gap-3 rounded-lg bg-slate-50 p-3 dark:bg-gray-900/40 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className={LABEL}>Calibration date</label>
            <input type="date" max={todayIso()} value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} />
            <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Set the day the work was actually done. The due date moves with it.</p>
          </div>
          <div>
            <label className={LABEL}>Next due date</label>
            <input type="date" min={date} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={FIELD} />
            <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Only change this to match the date printed on the certificate.</p>
          </div>
          <div>
            <label className={LABEL}>Result</label>
            <select value={result} onChange={(e) => setResult(e.target.value)} className={FIELD}>
              <option value="passed">Passed</option>
              <option value="failed">Failed</option>
            </select>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className={LABEL}>Notes</label>
            <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={FIELD} />
          </div>
          <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
            <button type="button" onClick={() => { setEditing(false); setDate(record.calibration_date); setResult(record.result); setNotes(record.notes || ""); setDueDate(record.next_due_date); }} className="rounded-lg border px-3 py-1.5 text-sm dark:border-gray-600 dark:text-gray-200">Cancel</button>
            <button type="button" disabled={busy || !date} onClick={save} className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      )}

      <div className="mt-3">
        <p className={LABEL}>Files</p>
        {record.files.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">No files attached.</p>
        ) : (
          <ul className="space-y-1">
            {record.files.map((f) => (
              <li key={f.file_id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-sm dark:border-gray-700">
                <button type="button" onClick={() => openFile(f)} className="min-w-0 truncate text-left font-medium text-blue-700 hover:underline dark:text-blue-300">
                  {f.kind === "generated_certificate" ? "📄 " : "📎 "}{f.filename}
                </button>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[11px] text-gray-500 dark:text-gray-400">{FILE_KIND_LABEL[f.kind] || "File"}</span>
                  {canDelete && f.kind !== "generated_certificate" && (
                    <button type="button" onClick={() => removeFile(f)} className="text-xs font-semibold text-red-600 hover:underline">Remove</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {canEdit && (
          <label className="mt-2 inline-block cursor-pointer rounded-lg border border-dashed border-blue-300 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300">
            + Add files
            <input type="file" multiple className="hidden" disabled={busy} onChange={addFiles} />
          </label>
        )}
      </div>
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </li>
  );
}

export default function CalibrationAssetPage() {
  const { asset_id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const role = tokenRole();
  const isAdmin = hasAdminAccess(role);
  const canEdit = !isViewerUser();

  const [asset, setAsset] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [files, setFiles] = useState([]);
  const [readInfo, setReadInfo] = useState(null);
  const [confirmSystem, setConfirmSystem] = useState(false);

  const onFilesPicked = async (event) => {
    const picked = [...(event.target.files || [])];
    setFiles(picked);
    setReadInfo(null);
    setConfirmSystem(false);
    const pdf = picked.find((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (!pdf || form.performed_by !== "vendor") return;
    try {
      const body = new FormData();
      body.append("file", pdf);
      const { data } = await API.post("/calibration/parse-certificate", body, { headers: { "Content-Type": "multipart/form-data" } });
      setForm((prev) => ({
        ...prev,
        calibration_date: data.calibration_date || prev.calibration_date,
        certificate_number: data.certificate_number || prev.certificate_number,
        next_due_date: data.next_due_date || prev.next_due_date,
        result: data.result || prev.result,
        notes: prev.notes || data.action_taken || "",
      }));
      const norm = (s) => String(s || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
      const mismatch = data.serial_number && asset?.serial_number && norm(data.serial_number) !== norm(asset.serial_number);
      const unverified = !data.serial_number || !asset?.serial_number;
      const nameMismatch = Boolean(
        data.asset_id &&
          asset?.asset_name &&
          !calibrationNamesMatch(data.asset_id, asset.asset_name) &&
          norm(data.asset_id) !== norm(asset.asset_name)
      );
      setReadInfo({ ok: true, data, mismatch, unverified, nameMismatch });
    } catch (err) {
      setReadInfo({ ok: false, message: apiErrorMessage(err, "Couldn't read this PDF. Enter the details manually.") });
    }
  };

  const load = async () => {
    try {
      const res = await API.get(`/calibration/assets/${asset_id}`);
      setAsset(res.data);
      setError("");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load this asset."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset_id]);

  const needsSystemConfirm = Boolean(readInfo?.ok && (readInfo.mismatch || readInfo.unverified || readInfo.nameMismatch));

  const submit = async (e) => {
    e.preventDefault();
    if (needsSystemConfirm && !confirmSystem) {
      setError("Confirm that this certificate belongs to this system before saving.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      Object.entries(form).forEach(([k, v]) => {
        if (v !== "") body.append(k, v);
      });
      files.forEach((f) => body.append("files", f));
      await API.post(`/calibration/assets/${asset_id}/records`, body, { headers: { "Content-Type": "multipart/form-data" } });
      setShowForm(false);
      setFiles([]);
      setForm(EMPTY_FORM);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not save calibration."));
    } finally {
      setBusy(false);
    }
  };

  const back = () => smartBack(navigate, location, "/dashboard/maintenance");

  if (loading) return <PageLoadingState title="Calibration" onBack={back} message="Loading asset…" />;
  if (!asset) {
    return (
      <div className="min-h-screen bg-transparent">
        <Header />
        <PageHeaderWithBack title="Calibration" onBack={back} />
        <p className="px-6 text-center text-red-600">{error || "Asset not found."}</p>
      </div>
    );
  }

  const meta = CAL_STATUS_META[asset.status] || CAL_STATUS_META.never;
  const internal = form.performed_by === "internal";

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />
      <PageHeaderWithBack title="Calibration" onBack={back} />

      <div className="mx-auto max-w-4xl space-y-4 px-4 pb-8 sm:px-6">
        <div className={`rounded-xl border p-4 shadow-sm ${meta.tone}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">{asset.asset_name}</h2>
              <p className="text-sm opacity-80">{[asset.description, asset.model, asset.serial_number && `S/N ${asset.serial_number}`, asset.asset_tag && `Tag ${asset.asset_tag}`, asset.project_name].filter(Boolean).join(" · ") || "—"}</p>
            </div>
            <div className="text-right">
              <p className="text-sm font-bold">{meta.label}</p>
              <p className="text-xs">{asset.next_due_date ? `${describeCalDue(asset.days_until_due)} · ${formatCalDate(asset.next_due_date)}` : "No calibration on file"}</p>
              <p className="text-[11px] opacity-70">Every {asset.interval_months} months</p>
            </div>
          </div>
        </div>

        {error && <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">{error}</p>}

        {canEdit && !showForm && (
          <button type="button" onClick={() => setShowForm(true)} className="w-full rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-blue-700">+ Record a calibration</button>
        )}

        {canEdit && showForm && (
          <form onSubmit={submit} className="space-y-3 rounded-xl border bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
            <h3 className="text-base font-bold text-gray-900 dark:text-gray-100">Record a calibration</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={LABEL}>Calibration date</label>
                <input required type="date" max={todayIso()} value={form.calibration_date} onChange={(e) => setForm({ ...form, calibration_date: e.target.value })} className={FIELD} />
                <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Use the day it was actually done — not the day you upload the certificates. MMIS works out the next due date from this day.</p>
              </div>
              <div>
                <label className={LABEL}>Result</label>
                <div className="flex gap-2">
                  {["passed", "failed"].map((r) => (
                    <button key={r} type="button" onClick={() => setForm({ ...form, result: r })} aria-pressed={form.result === r}
                      className={`flex-1 rounded-lg border px-3 py-2 text-sm font-bold ${form.result === r ? (r === "passed" ? "border-green-500 bg-green-50 text-green-800 ring-2 ring-green-500" : "border-red-500 bg-red-50 text-red-800 ring-2 ring-red-500") : "border-gray-300 text-gray-600 dark:border-gray-600 dark:text-gray-300"}`}>
                      {r === "passed" ? "Passed" : "Failed"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={LABEL}>Performed by</label>
                <div className="flex gap-2">
                  {["vendor", "internal"].map((p) => (
                    <button key={p} type="button" onClick={() => setForm({ ...form, performed_by: p })} aria-pressed={form.performed_by === p}
                      className={`flex-1 rounded-lg border px-3 py-2 text-sm font-bold capitalize ${form.performed_by === p ? "border-blue-500 bg-blue-50 text-blue-800 ring-2 ring-blue-500 dark:bg-blue-900/30 dark:text-blue-200" : "border-gray-300 text-gray-600 dark:border-gray-600 dark:text-gray-300"}`}>
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              {internal ? (
                <div>
                  <label className={LABEL}>Technician (optional)</label>
                  <input className={FIELD} placeholder="Defaults to you" value={form.technician} onChange={(e) => setForm({ ...form, technician: e.target.value })} />
                </div>
              ) : (
                <div>
                  <label className={LABEL}>Vendor name</label>
                  <input required className={FIELD} placeholder="e.g. Keysight Technologies" value={form.vendor_name} onChange={(e) => setForm({ ...form, vendor_name: e.target.value })} />
                </div>
              )}
              {!internal && (
                <div>
                  <label className={LABEL}>Certificate number</label>
                  <input className={FIELD} placeholder="e.g. WO-01271821" value={form.certificate_number} onChange={(e) => setForm({ ...form, certificate_number: e.target.value })} />
                </div>
              )}
              <div>
                <label className={LABEL}>Next due date (optional)</label>
                <input type="date" min={form.calibration_date} className={FIELD} value={form.next_due_date} onChange={(e) => setForm({ ...form, next_due_date: e.target.value })} />
                <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                  {internal ? "Leave empty: MMIS uses the end of the month, 6 months later (month-end rule)." : "Leave empty to use the same day 6 months later, or enter the date printed on the certificate."}
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL}>{internal ? "System-generated .txt file(s) (required)" : "Vendor certificate / report files"}</label>
                <input required={internal} type="file" multiple accept={internal ? ".txt,.pdf,.png,.jpg,.jpeg" : undefined} onChange={onFilesPicked} className="block w-full text-sm" />
                {readInfo?.ok && (
                  <div className={`mt-2 rounded-lg border px-3 py-2 text-xs ${needsSystemConfirm ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200" : "border-green-300 bg-green-50 text-green-900 dark:border-green-700 dark:bg-green-900/20 dark:text-green-200"}`}>
                    <p>
                      {readInfo.mismatch
                        ? `Careful: this certificate is for serial ${readInfo.data.serial_number}, but ${asset.asset_name} is ${asset.serial_number}. Check you picked the right system.`
                        : readInfo.nameMismatch
                          ? `Careful: this certificate names ${readInfo.data.asset_id}, but this record is ${asset.asset_name}. Check you picked the right system.`
                          : readInfo.unverified
                            ? `Read from the PDF: calibrated ${formatCalDate(readInfo.data.calibration_date)}${readInfo.data.certificate_number ? ` · ${readInfo.data.certificate_number}` : ""}. The certificate serial could not be checked against ${asset.asset_name}. Confirm this is the right system before saving.`
                            : `Read from the PDF: calibrated ${formatCalDate(readInfo.data.calibration_date)}${readInfo.data.certificate_number ? ` · ${readInfo.data.certificate_number}` : ""}${readInfo.data.serial_number ? ` · S/N ${readInfo.data.serial_number}` : ""}. Review the fields below.`}
                    </p>
                    {needsSystemConfirm && (
                      <label className="mt-2 flex items-start gap-2 font-semibold">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={confirmSystem}
                          onChange={(e) => setConfirmSystem(e.target.checked)}
                        />
                        <span>I confirmed this certificate belongs to {asset.asset_name}.</span>
                      </label>
                    )}
                  </div>
                )}
                {readInfo && !readInfo.ok && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{readInfo.message}</p>}
                <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                  {internal ? "MMIS will generate a PDF certificate from the txt output and keep the original txt files." : "Attach the certificates the vendor sent. You can add more files later."}
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className={LABEL}>Notes</label>
                <textarea rows={2} className={FIELD} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600 dark:text-gray-200">Cancel</button>
              <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">{busy ? "Saving…" : "Save calibration"}</button>
            </div>
          </form>
        )}

        <h3 className="pt-2 text-sm font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">History ({asset.records.length})</h3>
        {asset.records.length === 0 ? (
          <p className="rounded-xl border bg-white p-6 text-center text-sm text-gray-500 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-400">No calibration records yet.</p>
        ) : (
          <ul className="space-y-3">
            {asset.records.map((r) => (
              <RecordCard key={r.record_id} record={r} canEdit={canEdit} canDelete={isAdmin} onChanged={load} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
