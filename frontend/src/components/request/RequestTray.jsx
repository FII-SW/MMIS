import { useEffect, useMemo, useState } from "react";

/**
 * Sticky floor tray for multi-item requests.
 * Collapsed by default so the inventory list stays usable while adding.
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
  pulse = false,
}) {
  const [expanded, setExpanded] = useState(false);
  const [fixtureSearch, setFixtureSearch] = useState("");

  // Open tray when submit needs attention (missing fixture / error).
  useEffect(() => {
    if (error || (requiresFixture && lines.length > 0 && !fixtureId && expanded === false && pulse)) {
      // keep collapsed unless error
    }
    if (error) setExpanded(true);
  }, [error, requiresFixture, lines.length, fixtureId, expanded, pulse]);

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

  const needsFixture = requiresFixture && !fixtureId;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-3 sm:px-6">
      <div
        className={`pointer-events-auto w-full max-w-4xl overflow-hidden rounded-2xl border bg-white/95 shadow-2xl shadow-slate-900/15 backdrop-blur transition-shadow dark:bg-gray-900/95 ${
          pulse
            ? "border-emerald-400 shadow-emerald-500/20 dark:border-emerald-600"
            : needsFixture
              ? "border-amber-300 dark:border-amber-700"
              : "border-slate-200 dark:border-gray-600"
        }`}
      >
        <div className="flex items-center gap-2 px-3 py-2.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <span
              className={`inline-flex h-8 min-w-[2rem] items-center justify-center rounded-full px-2 text-sm font-bold text-white ${
                pulse ? "bg-emerald-600" : "bg-blue-600"
              }`}
            >
              {lines.length}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                Tray · {totalUnits} unit{totalUnits === 1 ? "" : "s"}
                {selectedName ? (
                  <span className="ml-1 font-normal text-slate-500 dark:text-gray-400">
                    · {selectedName}
                  </span>
                ) : needsFixture ? (
                  <span className="ml-1 font-normal text-amber-700 dark:text-amber-300">
                    · pick {equipmentLabel.toLowerCase()}
                  </span>
                ) : null}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-gray-400">
                {expanded ? "Hide details" : "Review qty, fixture & submit"}
              </p>
            </div>
            <svg
              className={`h-4 w-4 flex-shrink-0 text-slate-400 transition-transform ${
                expanded ? "rotate-180" : ""
              }`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              aria-hidden
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
            </svg>
          </button>

          {!expanded && (
            <button
              type="button"
              onClick={onSubmit}
              disabled={submitting || needsFixture}
              className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? "…" : "Submit"}
            </button>
          )}
        </div>

        {expanded && (
          <div className="max-h-[min(42vh,320px)] space-y-3 overflow-y-auto border-t border-slate-100 px-3 py-3 dark:border-gray-700">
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
                      className="h-8 w-8 rounded-lg border border-slate-200 text-base font-bold text-slate-700 hover:bg-white disabled:opacity-40 dark:border-gray-600 dark:text-gray-200"
                      aria-label="Decrease"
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
                      className="h-8 w-12 rounded-lg border border-slate-200 bg-white text-center text-sm font-semibold dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                    />
                    <button
                      type="button"
                      disabled={submitting || line.qty >= line.available}
                      onClick={() => onChangeQty(line.item_id, line.qty + 1)}
                      className="h-8 w-8 rounded-lg border border-slate-200 text-base font-bold text-slate-700 hover:bg-white disabled:opacity-40 dark:border-gray-600 dark:text-gray-200"
                      aria-label="Increase"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => onRemove(line.item_id)}
                      className="ml-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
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
                {selectedName && !fixtureSearch ? (
                  <div className="mb-1 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 dark:border-emerald-800 dark:bg-emerald-950/30">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-emerald-900 dark:text-emerald-200">
                      {selectedName}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onFixtureChange("");
                        setFixtureSearch("");
                      }}
                      className="text-xs font-semibold text-emerald-800 hover:underline dark:text-emerald-300"
                    >
                      Change
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      type="search"
                      value={fixtureSearch}
                      onChange={(e) => setFixtureSearch(e.target.value)}
                      placeholder={`Search ${equipmentLabel.toLowerCase()}…`}
                      className="mb-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                      autoFocus={!fixtureId}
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
                  </>
                )}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                Remarks (optional)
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

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onClear}
                disabled={submitting}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
              >
                Clear tray
              </button>
              <button
                type="button"
                onClick={onSubmit}
                disabled={submitting || needsFixture}
                className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting ? "Submitting…" : needsFixture ? `Select ${equipmentLabel}` : "Submit all"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
