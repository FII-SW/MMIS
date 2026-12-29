import {
  holdReasonLabel,
  isOnHold,
  lifecycleBadgeClass,
  lifecycleLabel,
} from "../../utils/fixtureLifecycle";
import PMStatusBadge from "./PMStatusBadge";
import { formatDate } from "./formatDate";
import { describeDue } from "./pmStatus";
import { pmTypeLabel } from "./pmTypes";
import { CAL_STATUS_META, describeCalDue } from "../../utils/calibration";

const ACCENT_BORDER = {
  // Soft accent only — Weekly/Biweekly cells carry the detail (avoid a wall of red pills).
  overdue: "border-l-rose-300 dark:border-l-rose-700",
  never: "border-l-gray-300 dark:border-l-gray-600",
  due_soon: "border-l-amber-300 dark:border-l-amber-700",
  ok: "border-l-emerald-300 dark:border-l-emerald-700",
  paused: "border-l-slate-300 dark:border-l-slate-600",
  on_hold: "border-l-amber-400 dark:border-l-amber-600",
  development: "border-l-sky-300 dark:border-l-sky-700",
};

function SortHeader({ label, column, sortKey, sortDir, onSort, className = "" }) {
  const active = sortKey === column;
  return (
    <th scope="col" className={`px-3 py-3 text-left ${className}`}>
      <button
        type="button"
        onClick={() => onSort(column)}
        className={`inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wide ${
          active ? "text-blue-700 dark:text-blue-300" : "text-gray-600 dark:text-gray-300"
        } hover:text-blue-700 dark:hover:text-blue-300`}
      >
        {label}
        <span className={`text-[10px] ${active ? "opacity-100" : "opacity-30"}`}>
          {active && sortDir === "desc" ? "▼" : "▲"}
        </span>
      </button>
    </th>
  );
}

function PMDueLabel({ entry }) {
  const label = describeDue(entry);
  // Quiet text for attention states — filled red pills make the whole table look alarmed.
  if (entry.state === "overdue") {
    return <span className="text-xs font-semibold text-rose-700 dark:text-rose-300">{label}</span>;
  }
  if (entry.state === "due_soon") {
    return <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">{label}</span>;
  }
  if (entry.state === "ok") {
    return <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">{label}</span>;
  }
  return <PMStatusBadge state={entry.state} label={label} />;
}

function CalibrationCell({ fixture, onOpen }) {
  const asset = fixture.calibration;
  const meta = CAL_STATUS_META[asset?.status] || CAL_STATUS_META.never;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(fixture, "calibration");
      }}
      title="Open calibration"
      className="group flex flex-col items-start gap-0.5 rounded-md px-1.5 py-1 text-left hover:bg-blue-50 dark:hover:bg-gray-700"
    >
      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.tone}`}>{meta.label}</span>
      <span className="text-[11px] text-gray-500 dark:text-gray-400">
        {asset ? describeCalDue(asset.days_until_due) : "Not linked yet"}
      </span>
    </button>
  );
}

function PMCell({ entry, type, onRecord }) {
  if (!entry) {
    return <span className="text-xs text-gray-300 dark:text-gray-600">—</span>;
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onRecord(type);
      }}
      title={`Open ${entry.label} checklist`}
      className="group flex flex-col items-start gap-0.5 rounded-md px-1.5 py-1 text-left hover:bg-blue-50 dark:hover:bg-gray-700"
    >
      <PMDueLabel entry={entry} />
      <span className="text-[11px] text-gray-500 dark:text-gray-400">
        {entry.last_performed_at ? `Last ${formatDate(entry.last_performed_at)}` : "Not recorded yet"}
        {entry.covered_by && ` · via ${pmTypeLabel(entry.covered_by)}`}
        {entry.last_result === "failed" && !entry.issue_fixed && (
          <span className="ml-1 font-semibold text-rose-700 dark:text-rose-300">· failed</span>
        )}
        {entry.issue_fixed && (
          <span className="ml-1 font-semibold text-emerald-700 dark:text-emerald-300">· fixed</span>
        )}
      </span>
    </button>
  );
}

function Tag({ children, tone = "gray" }) {
  const tones = {
    blue: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200",
    gray: "bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300",
    teal: "bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-200",
  };
  return (
    <span className={`inline-block max-w-full truncate rounded px-1.5 py-0.5 text-[11px] font-semibold ${tones[tone]}`}>
      {children}
    </span>
  );
}

const LIFE_LED = {
  production: "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]",
  on_hold: "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.75)]",
  development: "bg-sky-500 shadow-[0_0_8px_rgba(14,165,233,0.7)]",
};

function LifecycleCell({ status, holdReason }) {
  const life = status || "production";
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1.5 rounded border px-1.5 py-1 text-[11px] font-semibold ${lifecycleBadgeClass(
        life
      )}`}
      title={
        isOnHold(life) && holdReason
          ? `${lifecycleLabel(life)} · ${holdReasonLabel(holdReason)}`
          : lifecycleLabel(life)
      }
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${LIFE_LED[life] || LIFE_LED.production}`} aria-hidden />
      <span className="min-w-0 truncate">
        {lifecycleLabel(life)}
        {isOnHold(life) && holdReason ? (
          <span className="opacity-80"> · {holdReasonLabel(holdReason)}</span>
        ) : null}
      </span>
    </span>
  );
}

export default function FixturePMTable({
  fixtures,
  pmTypes,
  showLocation,
  sortKey,
  sortDir,
  onSort,
  onOpen,
  selectable = false,
  selectedIds = null,
  onToggleSelect,
  onToggleSelectAll,
  showCalibration = false,
}) {
  const sortProps = { sortKey, sortDir, onSort };
  const selected = selectedIds || new Set();
  const allSelected = selectable && fixtures.length > 0 && fixtures.every((fx) => selected.has(fx.fixture_id));
  const someSelected = selectable && fixtures.some((fx) => selected.has(fx.fixture_id));

  return (
    <div className="overflow-hidden rounded-xl border bg-white shadow-md dark:border-gray-700 dark:bg-gray-800">
      <div className="hidden md:block overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b dark:bg-gray-900/60 dark:border-gray-700">
            <tr>
              {selectable && (
                <th scope="col" className="w-10 px-2 py-3">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = someSelected && !allSelected;
                    }}
                    onChange={(e) => onToggleSelectAll?.(e.target.checked)}
                    aria-label="Select all fixtures on this page"
                    className="h-4 w-4 rounded border-gray-300"
                  />
                </th>
              )}
              <SortHeader label="Fixture" column="name" {...sortProps} />
              <SortHeader label="Category" column="category" {...sortProps} className="w-24" />
              <SortHeader label="Status" column="lifecycle" {...sortProps} className="w-36" />
              <SortHeader label="Line" column="line" {...sortProps} className="w-24" />
              {pmTypes.map((type) => (
                <th
                  key={type}
                  scope="col"
                  className="px-3 py-3 text-left text-xs font-bold uppercase tracking-wide text-gray-600 dark:text-gray-300"
                >
                  {pmTypeLabel(type)}
                </th>
              ))}
              {showCalibration && (
                <th scope="col" className="px-3 py-3 text-left text-xs font-bold uppercase tracking-wide text-gray-600 dark:text-gray-300">
                  Calibration
                </th>
              )}
              <th scope="col" className="px-3 py-3 w-20">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y dark:divide-gray-700">
            {fixtures.map((fx) => {
              const { pm } = fx;
              const life = fx.lifecycle_status || "production";
              const isSelected = selected.has(fx.fixture_id);
              return (
                <tr
                  key={fx.fixture_id}
                  onClick={() => onOpen(fx)}
                  className={`group cursor-pointer border-l-4 ${
                    ACCENT_BORDER[pm.state] || "border-l-transparent"
                  } hover:bg-blue-50/60 dark:hover:bg-gray-700/50 transition-colors ${
                    isSelected ? "bg-blue-50/80 dark:bg-blue-950/30" : ""
                  }`}
                >
                  {selectable && (
                    <td
                      className="px-2 py-2.5 align-top"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => onToggleSelect?.(fx.fixture_id)}
                        aria-label={`Select ${fx.fixture_name}`}
                        className="h-4 w-4 rounded border-gray-300"
                      />
                    </td>
                  )}
                  <td className="px-3 py-2.5 align-top">
                    <span
                      className="break-words font-semibold text-gray-900 dark:text-gray-100"
                      title={fx.fixture_name}
                    >
                      {fx.fixture_name}
                    </span>
                    {showLocation && (
                      <p className="text-xs font-medium text-gray-600 dark:text-gray-300">
                        {fx.project_name} · {fx.test_area}
                      </p>
                    )}
                    <p className="text-[11px] text-gray-500 dark:text-gray-400">
                      Asset {fx.asset_tag || "—"} · S/N {fx.fixture_serial_number || "—"}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    {fx.category ? (
                      <Tag tone="teal">{fx.category}</Tag>
                    ) : (
                      <span className="text-xs text-gray-300 dark:text-gray-600">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    <LifecycleCell status={life} holdReason={fx.hold_reason} />
                  </td>
                  <td className="px-3 py-2.5 align-top">
                    {fx.production_line ? (
                      <Tag tone="blue">{fx.production_line}</Tag>
                    ) : (
                      <span className="text-xs text-gray-300 dark:text-gray-600">—</span>
                    )}
                  </td>
                  {pmTypes.map((type) => (
                    <td key={type} className="px-2 py-1.5 align-top">
                      <PMCell entry={pm.status?.[type]} type={type} onRecord={(t) => onOpen(fx, t)} />
                    </td>
                  ))}
                  {showCalibration && (
                    <td className="px-2 py-1.5 align-top">
                      <CalibrationCell fixture={fx} onOpen={onOpen} />
                    </td>
                  )}
                  <td className="px-3 py-2.5 align-top text-right">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(fx);
                      }}
                      className="inline-flex items-center rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm group-hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-300"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ul className="md:hidden divide-y dark:divide-gray-700">
        {fixtures.map((fx) => {
          const { pm } = fx;
          const isSelected = selected.has(fx.fixture_id);
          return (
            <li
              key={fx.fixture_id}
              className={`border-l-4 ${ACCENT_BORDER[pm.state] || "border-l-transparent"} px-3 py-3 ${
                isSelected ? "bg-blue-50/80 dark:bg-blue-950/30" : ""
              }`}
            >
              <div className="mb-2 flex items-center gap-2">
                {selectable && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => onToggleSelect?.(fx.fixture_id)}
                    aria-label={`Select ${fx.fixture_name}`}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                )}
                <button type="button" onClick={() => onOpen(fx)} className="min-w-0 flex-1 text-left">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="break-words font-semibold text-gray-900 dark:text-gray-100" title={fx.fixture_name}>
                      {fx.fixture_name}
                    </p>
                    {showLocation && (
                      <p className="text-xs text-gray-600 dark:text-gray-300 truncate">
                        {fx.project_name} · {fx.test_area}
                      </p>
                    )}
                  </div>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {fx.category && <Tag tone="teal">{fx.category}</Tag>}
                  <LifecycleCell status={fx.lifecycle_status} holdReason={fx.hold_reason} />
                  {fx.production_line && <Tag tone="blue">{fx.production_line}</Tag>}
                </div>
                </button>
              </div>
              {pm.pm_types.length > 0 && (
                <div className="mt-2 grid grid-cols-2 gap-1">
                  {pm.pm_types.map((type) => (
                    <div key={type}>
                      <p className="px-1.5 text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                        {pm.status[type].label}
                      </p>
                      <PMCell entry={pm.status[type]} type={type} onRecord={(t) => onOpen(fx, t)} />
                    </div>
                  ))}
                </div>
              )}
              {showCalibration && (
                <div className="mt-2">
                  <p className="px-1.5 text-[11px] font-semibold text-gray-600 dark:text-gray-300">Calibration</p>
                  <CalibrationCell fixture={fx} onOpen={onOpen} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
