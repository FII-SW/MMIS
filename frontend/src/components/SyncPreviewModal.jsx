import { useEffect } from "react";

const ACTION_STYLE = {
  update: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
  create: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200",
};

/**
 * Review step for the inventory CSV sync. Nothing has been saved yet: `preview` is the server's
 * dry-run result. The admin confirms to apply the same file, or cancels.
 */
export default function SyncPreviewModal({ fileName, preview, busy, error, onConfirm, onCancel }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onCancel();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const nothing = preview.updated + preview.created === 0;
  const rows = preview.preview || [];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Review inventory sync">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl dark:bg-gray-800 sm:rounded-2xl">
        <div className="border-b px-5 py-4 dark:border-gray-700">
          <h2 className="text-lg font-bold text-gray-900 dark:text-gray-100">Review before syncing</h2>
          <p className="mt-0.5 break-all text-xs text-gray-500 dark:text-gray-400">{fileName} — nothing has been changed yet.</p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-blue-50 px-3 py-1 font-semibold text-blue-800 dark:bg-blue-900/30 dark:text-blue-200">{preview.updated} to update</span>
            <span className="rounded-full bg-green-50 px-3 py-1 font-semibold text-green-800 dark:bg-green-900/30 dark:text-green-200">{preview.created} to create</span>
            <span className="rounded-full bg-gray-100 px-3 py-1 font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200">{preview.skipped} unchanged / skipped</span>
            {preview.error_count > 0 && (
              <span className="rounded-full bg-red-50 px-3 py-1 font-semibold text-red-700 dark:bg-red-900/30 dark:text-red-200">{preview.error_count} row problem(s)</span>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {rows.length === 0 && <p className="py-4 text-center text-sm text-gray-500 dark:text-gray-400">No item changes found in this file.</p>}
          {rows.length > 0 && (
            <ul className="divide-y dark:divide-gray-700">
              {rows.map((row) => (
                <li key={`${row.row}-${row.action}`} className="py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${ACTION_STYLE[row.action]}`}>{row.action}</span>
                    <span className="font-semibold text-gray-900 dark:text-gray-100">{row.item_name}</span>
                    <span className="font-mono text-xs text-gray-500">{row.part_number}</span>
                    <span className="text-xs text-gray-500">Row {row.row}</span>
                  </div>
                  <p className="mt-0.5 break-words text-xs text-gray-600 dark:text-gray-300">
                    {[row.project, row.test_area].filter(Boolean).join(" · ")} — {row.changes.join(", ")}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {preview.preview_truncated && <p className="py-2 text-center text-xs text-gray-500">Showing the first {rows.length} changes; the rest are applied too.</p>}

          {preview.error_count > 0 && (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-800 dark:bg-red-900/20 dark:text-red-200">
              <p className="mb-1 font-semibold">These rows will be skipped:</p>
              <ul className="space-y-0.5">
                {(preview.errors || []).slice(0, 10).map((e) => (
                  <li key={`${e.row}-${e.error}`}>Row {e.row}: {e.error}</li>
                ))}
              </ul>
              {preview.error_count > 10 && <p className="mt-1">…and {preview.error_count - 10} more.</p>}
            </div>
          )}
        </div>

        {error && <p className="px-5 pb-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <div className="flex flex-col-reverse gap-2 border-t px-5 py-3 dark:border-gray-700 sm:flex-row sm:justify-end">
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-lg border px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700">Cancel</button>
          <button type="button" disabled={busy || nothing} onClick={onConfirm} className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50">
            {busy ? "Applying…" : nothing ? "Nothing to apply" : `Apply ${preview.updated + preview.created} change(s)`}
          </button>
        </div>
      </div>
    </div>
  );
}
