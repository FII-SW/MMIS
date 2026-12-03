import { useMemo, useState } from "react";

/**
 * Sticky floor tray for multi-item requests.
 * lines: [{ item_id, item_name, qty, available, unit }]
 */
export default function RequestTray({
  lines,
  onChangeQty,
  onRemove,
  onClear,
  onSubmit,
  submitting,
  requiresFixture,
  equipmentLabel = "Fixture",
  fixtures = [],
  fixtureId,
  onFixtureChange,
  remarks,
  onRemarksChange,
  error,
}) {
  const [expanded, setExpanded] = useState(true);
  const [fixtureSearch, setFixtureSearch] = useState("");

  const totalUnits = useMemo(
    () => lines.reduce((sum, line) => sum + (Number(line.qty) || 0), 0),
    [lines]
  );

  const filteredFixtures = useMemo(() => {
    const q = fixtureSearch.trim().toLowerCase();
    if (!q) return fixtures;
    return fixtures.filter(
      (fx) =>
        (fx.fixture_name || "").toLowerCase().includes(q) ||
        (fx.test_area || "").toLowerCase().includes(q)
    );
  }, [fixtures, fixtureSearch]);

  const selectedName =
    fixtures.find((fx) => String(fx.fixture_id) === String(fixtureId))?.fixture_name || "";

  if (!lines.length) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-3 sm:px-6">
      <div className="pointer-events-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-2xl shadow-slate-900/15 backdrop-blur dark:border-gray-600 dark:bg-gray-900/95">
        <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2 dark:border-gray-700">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span className="inline-flex h-7 min-w-[1.75rem] items-center justify-center rounded-full bg-blue-600 px-2 text-xs font-bold text-white">
              {lines.length}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                Floor tray · {totalUnits} unit{totalUnits === 1 ? "" : "s"}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-gray-400">
                {expanded ? "Tap to collapse" : "Tap to review & submit"}
              </p>
            </div>
          </button>
          <button
            type="button"
            onClick={onClear}
            disabled={submitting}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100 dark:hover:bg-gray-800"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={submitting || (requiresFixture && !fixtureId)}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? "Submitting…" : "Submit all"}
          </button>
        </div>

        {expanded && (
          <div className="max-h-[min(50vh,360px)] space-y-3 overflow-y-auto px-3 py-3">
            <ul className="space-y-2">
              {lines.map((line) => (
                <li
                  key={line.item_id}
                  className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-2 dark:border-gray-700 dark:bg-gray-800/60"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-gray-100">
                      {line.item_name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-gray-400">
                      Avail {line.available}
                      {line.unit ? ` ${line.unit}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={submitting || line.qty <= 1}
                      onClick={() => onChangeQty(line.item_id, line.qty - 1)}
                      className="h-7 w-7 rounded-md border border-slate-200 text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-40 dark:border-gray-600 dark:text-gray-200"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, line.available)}
                      value={line.qty}
                      disabled={submitting}
                      onChange={(e) => onChangeQty(line.item_id, Number(e.target.value) || 1)}
                      className="h-7 w-12 rounded-md border border-slate-200 bg-white text-center text-sm font-semibold dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={submitting || line.qty >= line.available}
                      onClick={() => onChangeQty(line.item_id, line.qty + 1)}
                      className="h-7 w-7 rounded-md border border-slate-200 text-sm font-bold text-slate-700 hover:bg-white disabled:opacity-40 dark:border-gray-600 dark:text-gray-200"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => onRemove(line.item_id)}
                      className="ml-1 rounded-md px-1.5 py-1 text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            {requiresFixture && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                  {equipmentLabel} <span className="text-red-500">*</span>
                </label>
                <input
                  type="search"
                  value={fixtureSearch || selectedName}
                  onChange={(e) => {
                    setFixtureSearch(e.target.value);
                    if (fixtureId) onFixtureChange("");
                  }}
                  onFocus={() => setFixtureSearch("")}
                  placeholder={`Search ${equipmentLabel.toLowerCase()}…`}
                  className="mb-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                />
                <div className="max-h-28 overflow-y-auto rounded-lg border border-slate-200 dark:border-gray-600">
                  {filteredFixtures.length === 0 ? (
                    <p className="px-2 py-2 text-xs text-slate-400">No matches</p>
                  ) : (
                    filteredFixtures.slice(0, 40).map((fx) => (
                      <button
                        key={fx.fixture_id}
                        type="button"
                        onClick={() => {
                          onFixtureChange(String(fx.fixture_id));
                          setFixtureSearch("");
                        }}
                        className={`block w-full truncate px-2.5 py-1.5 text-left text-xs ${
                          String(fixtureId) === String(fx.fixture_id)
                            ? "bg-blue-600 font-semibold text-white"
                            : "text-slate-700 hover:bg-blue-50 dark:text-gray-200 dark:hover:bg-gray-700"
                        }`}
                      >
                        {fx.fixture_name}
                        {fx.test_area ? (
                          <span className="ml-1 opacity-70">· {fx.test_area}</span>
                        ) : null}
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                Remarks (optional, applies to all)
              </label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => onRemarksChange(e.target.value)}
                disabled={submitting}
                placeholder="Shared note for this tray"
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
              />
            </div>

            {error && (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
