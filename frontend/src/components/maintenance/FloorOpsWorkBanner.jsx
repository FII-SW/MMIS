import { LIFECYCLE_OPTIONS, lifecycleLabel } from "../../utils/fixtureLifecycle";

const LIFE_TILE = {
  production: {
    led: "bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.85)]",
    active: "ring-2 ring-emerald-300/80 bg-emerald-500/15",
    label: "RUN",
  },
  on_hold: {
    led: "bg-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.85)]",
    active: "ring-2 ring-amber-300/80 bg-amber-500/15",
    label: "HOLD",
  },
  development: {
    led: "bg-sky-400 shadow-[0_0_12px_rgba(56,189,248,0.85)]",
    active: "ring-2 ring-sky-300/80 bg-sky-500/15",
    label: "DEV",
  },
};

/**
 * Industrial floor-ops strip for the fixture work list:
 * location + Production/Hold/Dev counts (click to filter) + PM health bar.
 */
export default function FloorOpsWorkBanner({
  project,
  testArea,
  allMode,
  fixtureCount,
  lifecycleCounts,
  lifecycleFilter,
  onLifecycleFilter,
  overdue = 0,
  dueSoon = 0,
  upToDatePct = 0,
  pmTypes = [],
}) {
  const locationMain = allMode ? "ALL PROJECTS" : project || "—";
  const locationSub = allMode ? "PM fixtures" : testArea || "All test areas";

  return (
    <section className="mmis-pm-hero relative overflow-hidden rounded-2xl text-white shadow-lg">
      <div className="mmis-pm-scan pointer-events-none absolute inset-0 opacity-40" aria-hidden />
      <div className="relative z-10 space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="mmis-pm-font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-teal-200/80">
              Floor ops · Select fixture
            </p>
            <h2 className="mmis-pm-font-display mt-1 truncate text-2xl font-bold tracking-tight sm:text-3xl">
              {locationMain}
            </h2>
            <p className="mmis-pm-font-mono mt-1 text-xs uppercase tracking-wider text-slate-300">
              {locationSub}
              {pmTypes.length > 0 ? ` · ${pmTypes.join(" · ")}` : ""}
              {` · ${fixtureCount} fixture${fixtureCount === 1 ? "" : "s"}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-right backdrop-blur-sm">
              <p className="mmis-pm-font-mono text-[10px] uppercase tracking-wider text-slate-400">
                PM up to date
              </p>
              <p className="mmis-pm-font-display text-2xl font-bold tabular-nums text-teal-200">
                {upToDatePct}
                <span className="text-sm font-semibold text-teal-200/70">%</span>
              </p>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-right backdrop-blur-sm">
              <p className="mmis-pm-font-mono text-[10px] uppercase tracking-wider text-slate-400">
                Attention
              </p>
              <p className="mmis-pm-font-display text-2xl font-bold tabular-nums">
                <span className="text-orange-300">{overdue}</span>
                <span className="mx-1 text-slate-500">/</span>
                <span className="text-amber-200">{dueSoon}</span>
              </p>
              <p className="mmis-pm-font-mono text-[9px] uppercase tracking-wider text-slate-500">
                overdue / due soon
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {LIFECYCLE_OPTIONS.map((opt) => {
            const tone = LIFE_TILE[opt.value] || LIFE_TILE.production;
            const count = lifecycleCounts?.[opt.value] || 0;
            const active = lifecycleFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onLifecycleFilter(active ? "all" : opt.value)}
                aria-pressed={active}
                className={`mmis-pm-stat group flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-3 text-left backdrop-blur-sm transition hover:bg-white/10 ${
                  active ? tone.active : ""
                }`}
              >
                <span className={`h-3 w-3 shrink-0 rounded-full ${tone.led}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="mmis-pm-font-mono flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-300">
                    {tone.label}
                    <span className="truncate font-normal normal-case tracking-normal text-slate-400">
                      {lifecycleLabel(opt.value)}
                    </span>
                  </span>
                  <span className="mmis-pm-font-display mt-0.5 block text-2xl font-bold tabular-nums text-white">
                    {count}
                  </span>
                </span>
                <span className="mmis-pm-font-mono text-[10px] uppercase tracking-wider text-slate-500 group-hover:text-teal-200">
                  {active ? "Filtered" : "Filter"}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
