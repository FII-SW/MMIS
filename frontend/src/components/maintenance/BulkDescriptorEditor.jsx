import { useMemo, useState } from "react";
import API from "../../api";
import { useFixtureDescriptorOptions } from "../FixtureDescriptorFields";
import { apiErrorMessage } from "../../utils/apiError";
import { categoriesForTestArea } from "../../utils/categories";
import { isOnHold } from "../../utils/fixtureLifecycle";
import {
  composeFixtureName,
  defaultCategoryForTestArea,
  normalizeCategoryToken,
  parseFixtureNameParts,
} from "../../utils/fixtureNaming";
import FixtureLifecycleFields from "./FixtureLifecycleFields";

const INPUT_CLASS =
  "w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white";

/** Keep each request small so proxies / workers don't time out on large fixture lists. */
const SAVE_CHUNK_SIZE = 40;
const FIELD_KEYS = [
  "asset_tag",
  "fixture_serial_number",
  "manufacturer",
  "production_line",
  "lifecycle_status",
  "hold_reason",
  "category",
  "fixture_number",
];

function clean(value) {
  return (value || "").trim();
}

function draftFromFixture(fx) {
  const parsed = parseFixtureNameParts(
    fx.fixture_name || "",
    fx.project_name || "",
    fx.test_area || "",
    fx.category || ""
  );
  return {
    asset_tag: fx.asset_tag || "",
    fixture_serial_number: fx.fixture_serial_number || "",
    manufacturer: fx.manufacturer || "",
    production_line: fx.production_line || "",
    lifecycle_status: fx.lifecycle_status || "production",
    hold_reason: fx.hold_reason || "",
    category: parsed.category || defaultCategoryForTestArea(fx.test_area) || "",
    fixture_number: parsed.fixtureNumber || "",
  };
}

function previewName(fx, draft) {
  return (
    composeFixtureName({
      projectName: fx.project_name,
      testArea: fx.test_area,
      category: draft.category,
      fixtureNumber: draft.fixture_number,
    }) || fx.fixture_name
  );
}

export default function BulkDescriptorEditor({ fixtures, onClose, onSaved }) {
  const options = useFixtureDescriptorOptions();
  const [drafts, setDrafts] = useState(() =>
    Object.fromEntries(fixtures.map((fx) => [fx.fixture_id, draftFromFixture(fx)]))
  );
  const [selected, setSelected] = useState(() => new Set());
  const [applyManufacturer, setApplyManufacturer] = useState("");
  const [applyLine, setApplyLine] = useState("");
  const [applyCategory, setApplyCategory] = useState("");
  const [applyStatus, setApplyStatus] = useState("");
  const [applyHold, setApplyHold] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState("");
  const [error, setError] = useState("");

  const categoryOptions = useMemo(
    () => categoriesForTestArea("", options.categories || []),
    [options.categories]
  );

  const draftFor = (fx) => drafts[fx.fixture_id] || draftFromFixture(fx);

  const changed = useMemo(
    () =>
      fixtures.filter((fx) => {
        const draft = drafts[fx.fixture_id];
        if (!draft) return false;
        const baseline = draftFromFixture(fx);
        return FIELD_KEYS.some((key) => clean(draft[key]) !== clean(baseline[key]));
      }),
    [fixtures, drafts]
  );

  // fixture_id can arrive as number or string depending on the API payload — normalize so
  // checkboxes, Apply, and Save all agree on the same Set membership.
  const fixtureKey = (id) => String(id);
  const isSelected = (id) => selected.has(fixtureKey(id));
  const selectedFixtures = fixtures.filter((fx) => isSelected(fx.fixture_id));
  const selectedCount = selectedFixtures.length;
  const allSelected = fixtures.length > 0 && selectedCount === fixtures.length;

  const setField = (fx, field, value) =>
    setDrafts((prev) => {
      const current = { ...(prev[fx.fixture_id] || draftFor(fx)), [field]: value };
      if (field === "lifecycle_status" && value !== "on_hold") current.hold_reason = "";
      if (field === "category") current.category = normalizeCategoryToken(value);
      return { ...prev, [fx.fixture_id]: current };
    });

  const toggle = (id) =>
    setSelected((prev) => {
      const key = fixtureKey(id);
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleAll = () =>
    setSelected(allSelected ? new Set() : new Set(fixtures.map((fx) => fixtureKey(fx.fixture_id))));

  const canApply =
    selectedCount > 0 &&
    Boolean(
      applyLine.trim() ||
        applyManufacturer.trim() ||
        applyCategory.trim() ||
        applyStatus.trim()
    );

  const buildBulkPatch = (fx, draft) => {
    const baseline = draftFromFixture(fx);
    const patch = { fixture_id: Number(fx.fixture_id) };
    FIELD_KEYS.forEach((key) => {
      if (key === "fixture_number") return;
      const next = clean(draft[key]);
      const prev = clean(baseline[key]);
      if (next !== prev) {
        if (key === "lifecycle_status") patch[key] = next || "production";
        else if (key === "hold_reason") patch[key] = next || null;
        else if (key === "category") patch[key] = next || null;
        else patch[key] = next || null;
      }
    });
    if (patch.lifecycle_status && patch.lifecycle_status !== "on_hold") {
      patch.hold_reason = null;
    }
    const nextName = previewName(fx, draft);
    if (nextName && nextName !== (fx.fixture_name || "")) {
      patch.fixture_name = nextName;
      patch.category = normalizeCategoryToken(draft.category) || null;
    }
    return patch;
  };

  const saveUpdates = async (updates) => {
    if (updates.length === 0) {
      setError("Nothing to save — the selected fixtures already have these values.");
      return;
    }
    setSaving(true);
    setError("");
    setSaveProgress("");
    try {
      const total = updates.length;
      for (let i = 0; i < updates.length; i += SAVE_CHUNK_SIZE) {
        const chunk = updates.slice(i, i + SAVE_CHUNK_SIZE);
        const done = Math.min(i + chunk.length, total);
        setSaveProgress(`Saving ${done} of ${total}…`);
        await API.patch("/fixtures/bulk-descriptors", { updates: chunk });
      }
      onSaved(
        updates.map((row) => ({
          ...row,
          fixture_name: row.fixture_name,
          category: row.category,
        }))
      );
    } catch (err) {
      setError(apiErrorMessage(err, "Failed to save changes."));
    } finally {
      setSaving(false);
      setSaveProgress("");
    }
  };

  /** Fill selected rows from the bulk bar and save them to the server in one step. */
  const applyToSelected = async () => {
    if (selectedCount === 0 || saving) return;
    if (!canApply) return;

    if (applyStatus === "on_hold" && !applyHold.trim()) {
      setError("Select a hold location (Warehouse, PM, or N/A) before applying On Hold.");
      return;
    }

    const nextDrafts = { ...drafts };
    const updates = [];

    for (const fx of selectedFixtures) {
      const current = { ...(nextDrafts[fx.fixture_id] || draftFor(fx)) };
      const status = applyStatus.trim() ? applyStatus : current.lifecycle_status;
      const draft = {
        ...current,
        manufacturer: applyManufacturer.trim() ? applyManufacturer.trim() : current.manufacturer,
        production_line: applyLine.trim() ? applyLine.trim() : current.production_line,
        category: applyCategory.trim()
          ? normalizeCategoryToken(applyCategory)
          : current.category,
        lifecycle_status: status,
        hold_reason:
          status === "on_hold"
            ? applyHold.trim()
              ? applyHold.trim()
              : current.hold_reason
            : "",
      };
      if (applyCategory.trim() && !clean(draft.fixture_number)) {
        setError(
          `Fixture number is missing for ${fx.fixture_name || fx.fixture_id}. Fill # in the row, then try again.`
        );
        return;
      }
      nextDrafts[fx.fixture_id] = draft;
      const patch = buildBulkPatch(fx, draft);
      if (Object.keys(patch).length > 1) updates.push(patch);
    }

    setDrafts(nextDrafts);
    await saveUpdates(updates);
  };

  const handleCancel = () => {
    if (changed.length > 0 && !window.confirm(`Discard ${changed.length} unsaved change(s)?`)) return;
    onClose();
  };

  const handleSave = async () => {
    if (changed.length === 0 || saving) return;
    const missingHold = changed.filter(
      (fx) => isOnHold(drafts[fx.fixture_id]?.lifecycle_status) && !clean(drafts[fx.fixture_id]?.hold_reason)
    );
    if (missingHold.length > 0) {
      setError(
        `Select a hold location (Warehouse, PM, or N/A) for: ${missingHold
          .slice(0, 5)
          .map((fx) => fx.fixture_name)
          .join(", ")}${missingHold.length > 5 ? "…" : ""}`
      );
      return;
    }
    const renamed = changed.filter((fx) => {
      const draft = drafts[fx.fixture_id];
      const nextName = previewName(fx, draft);
      return nextName && nextName !== (fx.fixture_name || "");
    });
    const missingNumber = renamed.filter((fx) => !clean(drafts[fx.fixture_id]?.fixture_number));
    if (missingNumber.length > 0) {
      setError(
        `Fixture number is required to rebuild the name for: ${missingNumber
          .slice(0, 5)
          .map((fx) => fx.fixture_name)
          .join(", ")}${missingNumber.length > 5 ? "…" : ""}`
      );
      return;
    }

    const updates = changed
      .map((fx) => buildBulkPatch(fx, drafts[fx.fixture_id]))
      .filter((row) => Object.keys(row).length > 1);
    await saveUpdates(updates);
  };

  return (
    <div className="rounded-xl border border-blue-200 bg-white shadow-sm dark:border-blue-800 dark:bg-gray-800">
      <datalist id="bulk-manufacturer-options">
        {options.manufacturers.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id="bulk-line-options">
        {options.production_lines.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>
      <datalist id="bulk-category-options">
        {categoryOptions.map((value) => (
          <option key={value} value={value} />
        ))}
      </datalist>

      <div className="flex flex-col gap-2 border-b border-gray-200 p-3 dark:border-gray-700">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Edit fixture info</p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Check fixtures, fill Category / Line / Manufacturer / Status, then click Apply &amp; save.
              Or edit cells one-by-one and use Save.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-md border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || changed.length === 0}
              className="rounded-md bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
            >
              {saving
                ? saveProgress || "Saving…"
                : `Save ${changed.length} change${changed.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-lg bg-gray-50 p-2 dark:bg-gray-900/40">
          <span className="text-xs font-semibold text-gray-600 dark:text-gray-300">
            {selectedCount} selected → fill values below, then Apply &amp; save
          </span>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <input
              type="text"
              list="bulk-category-options"
              value={applyCategory}
              onChange={(e) => setApplyCategory(e.target.value)}
              placeholder="Category (leave blank to keep)"
              maxLength={40}
              className={INPUT_CLASS + " sm:max-w-[11rem]"}
            />
            <input
              type="text"
              list="bulk-line-options"
              value={applyLine}
              onChange={(e) => setApplyLine(e.target.value)}
              placeholder="Line (leave blank to keep)"
              maxLength={50}
              className={INPUT_CLASS + " sm:max-w-[10rem]"}
            />
            <input
              type="text"
              list="bulk-manufacturer-options"
              value={applyManufacturer}
              onChange={(e) => setApplyManufacturer(e.target.value)}
              placeholder="Manufacturer (leave blank to keep)"
              maxLength={100}
              className={INPUT_CLASS + " sm:max-w-[14rem]"}
            />
            <select
              value={applyStatus}
              onChange={(e) => {
                setApplyStatus(e.target.value);
                if (e.target.value !== "on_hold") setApplyHold("");
              }}
              aria-label="Apply status"
              className={INPUT_CLASS + " sm:max-w-[10rem]"}
            >
              <option value="">Status (keep)</option>
              <option value="production">Production</option>
              <option value="on_hold">On Hold</option>
              <option value="development">Development</option>
            </select>
            {applyStatus === "on_hold" && (
              <select
                value={applyHold}
                onChange={(e) => setApplyHold(e.target.value)}
                aria-label="Apply hold location"
                className={INPUT_CLASS + " sm:max-w-[10rem]"}
              >
                <option value="">Hold location…</option>
                <option value="warehouse">Warehouse</option>
                <option value="pm">PM</option>
                <option value="n_a">N/A</option>
              </select>
            )}
            <button
              type="button"
              onClick={applyToSelected}
              disabled={!canApply || saving}
              className="shrink-0 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {saving ? saveProgress || "Saving…" : "Apply & save"}
            </button>
          </div>
        </div>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      </div>

      <div className="max-h-[60vh] overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-900">
            <tr className="text-left text-xs uppercase text-gray-500 dark:text-gray-400">
              <th className="w-10 px-3 py-2">
                <input type="checkbox" checked={allSelected} onChange={toggleAll} aria-label="Select all" />
              </th>
              <th className="px-3 py-2 font-semibold min-w-[12rem]">Fixture name</th>
              <th className="px-3 py-2 font-semibold w-28">Category</th>
              <th className="px-3 py-2 font-semibold w-20">#</th>
              <th className="px-3 py-2 font-semibold w-44">Status</th>
              <th className="px-3 py-2 font-semibold w-36">Asset tag</th>
              <th className="px-3 py-2 font-semibold w-36">Serial number</th>
              <th className="px-3 py-2 font-semibold w-28">Line</th>
              <th className="px-3 py-2 font-semibold w-44">Manufacturer</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
            {fixtures.map((fx) => {
              const draft = draftFor(fx);
              const isChanged = changed.includes(fx);
              const nextName = previewName(fx, draft);
              const nameChanged = nextName !== (fx.fixture_name || "");
              return (
                <tr key={fx.fixture_id} className={isChanged ? "bg-yellow-50 dark:bg-yellow-900/10" : ""}>
                  <td className="px-3 py-1.5">
                    <input
                      type="checkbox"
                      checked={isSelected(fx.fixture_id)}
                      onChange={() => toggle(fx.fixture_id)}
                      aria-label={`Select ${fx.fixture_name}`}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <p
                      className={`font-medium ${
                        nameChanged
                          ? "text-blue-700 dark:text-blue-300"
                          : "text-gray-800 dark:text-gray-100"
                      }`}
                      title={nextName}
                    >
                      {nextName}
                    </p>
                    {nameChanged && (
                      <p className="text-[10px] text-gray-500 dark:text-gray-400">
                        was {fx.fixture_name}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="text"
                      list="bulk-category-options"
                      value={draft.category}
                      onChange={(e) => setField(fx, "category", e.target.value)}
                      placeholder="e.g. V3AD"
                      maxLength={40}
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="text"
                      value={draft.fixture_number}
                      onChange={(e) => setField(fx, "fixture_number", e.target.value)}
                      placeholder="01"
                      maxLength={20}
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <FixtureLifecycleFields
                      compact
                      lifecycleStatus={draft.lifecycle_status}
                      holdReason={draft.hold_reason}
                      onChange={(field, value) => setField(fx, field, value)}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="text"
                      value={draft.asset_tag}
                      onChange={(e) => setField(fx, "asset_tag", e.target.value)}
                      placeholder="Asset tag"
                      maxLength={50}
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="text"
                      value={draft.fixture_serial_number}
                      onChange={(e) => setField(fx, "fixture_serial_number", e.target.value)}
                      placeholder="Serial number"
                      maxLength={50}
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="text"
                      list="bulk-line-options"
                      value={draft.production_line}
                      onChange={(e) => setField(fx, "production_line", e.target.value)}
                      placeholder="e.g. LINE 7"
                      maxLength={50}
                      className={INPUT_CLASS}
                    />
                  </td>
                  <td className="px-3 py-1.5">
                    <input
                      type="text"
                      list="bulk-manufacturer-options"
                      value={draft.manufacturer}
                      onChange={(e) => setField(fx, "manufacturer", e.target.value)}
                      placeholder="e.g. BOJAY ELECTRONICS CO"
                      maxLength={100}
                      className={INPUT_CLASS}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
