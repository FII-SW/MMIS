import { useEffect, useId, useRef, useState } from "react";
import { openLinkedApp } from "../config/linkedApps";
import useLinkedApps from "../hooks/useLinkedApps";

function WaffleIcon({ className = "h-5 w-5" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {[0, 1, 2].flatMap((row) =>
        [0, 1, 2].map((col) => (
          <circle key={`${row}-${col}`} cx={5 + col * 7} cy={5 + row * 7} r={1.85} />
        ))
      )}
    </svg>
  );
}

function ExternalIcon({ className = "h-3.5 w-3.5" }) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <path d="M11 3a1 1 0 100 2h2.586l-6.293 6.293a1 1 0 101.414 1.414L15 6.414V9a1 1 0 102 0V4a1 1 0 00-1-1h-5z" />
      <path d="M5 5a2 2 0 00-2 2v8a2 2 0 002 2h8a2 2 0 002-2v-3a1 1 0 10-2 0v3H5V7h3a1 1 0 000-2H5z" />
    </svg>
  );
}

/** Google-style app launcher for sister tools (L6 Test Dashboard, Tickets, …). */
export default function AppLauncher() {
  const linkedApps = useLinkedApps();
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointer = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  if (!linkedApps.length) return null;

  return (
    <div className="relative" ref={rootRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        title="Open apps"
        aria-label="Open apps"
        className={`rounded-full p-2 transition-colors ${
          open
            ? "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-200"
            : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
        }`}
      >
        <WaffleIcon />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Apps"
          className="absolute right-0 z-50 mt-2 w-[19.5rem] max-w-[calc(100vw-1.25rem)] overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl shadow-slate-900/10 dark:border-gray-600 dark:bg-gray-800 dark:shadow-black/40"
        >
          <div className="border-b border-slate-100 bg-gradient-to-r from-slate-50 to-blue-50/60 px-4 py-3 dark:border-gray-700 dark:from-gray-800 dark:to-blue-950/40">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
              Foxconn apps
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-800 dark:text-slate-100">
              Jump to a sister tool
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 p-3">
            {linkedApps.map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => {
                  openLinkedApp(app);
                  setOpen(false);
                }}
                className="group flex w-full items-start gap-3 rounded-xl border border-transparent bg-slate-50/80 p-3 text-left transition hover:border-blue-200 hover:bg-blue-50 hover:shadow-sm dark:bg-gray-900/50 dark:hover:border-blue-700 dark:hover:bg-blue-950/40"
              >
                <span
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-sm font-bold tracking-wide text-white shadow-sm ${app.iconBg}`}
                >
                  {app.shortName}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {app.name}
                    </span>
                    <ExternalIcon className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-0 transition group-hover:opacity-100 dark:text-slate-500" />
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-slate-500 dark:text-slate-400">
                    {app.description}
                  </span>
                  {app.badge && (
                    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                      {app.badge}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>

          <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-400 dark:border-gray-700 dark:text-slate-500">
            Opens in a new browser tab
          </p>
        </div>
      )}
    </div>
  );
}
