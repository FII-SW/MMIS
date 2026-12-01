import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import API from "../../api";
import { isAdminUser } from "../../utils/auth";
import {
  holdReasonLabel,
  isOnHold,
  lifecycleBadgeClass,
  lifecycleLabel,
} from "../../utils/fixtureLifecycle";
import {
  categoryRequiredForTestArea,
  composeFixtureName,
  defaultCategoryForTestArea,
  normalizeCategoryToken,
  parseFixtureNameParts,
} from "../../utils/fixtureNaming";
import FixtureCategoryField from "../FixtureCategoryField";
import FixtureDescriptorFields from "../FixtureDescriptorFields";
import FixtureLifecycleFields from "./FixtureLifecycleFields";

function Field({ label, value, highlight = false }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{label}</p>
      <p
        className={`break-words rounded-md border px-3 py-2 text-sm ${
          highlight
            ? "border-blue-200 bg-blue-50 font-semibold text-blue-800 dark:border-blue-800 dark:bg-blue-900/20 dark:text-blue-200"
            : "border-gray-200 bg-gray-50 text-gray-800 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200"
        }`}
      >
        {value || <span className="font-normal text-gray-400 dark:text-gray-500">(none)</span>}
      </p>
    </div>
  );
}

export default function FixtureDetailsPanel({ fixture, onUpdated }) {
  const isAdmin = isAdminUser();
  const [editing, setEditing] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draft, setDraft] = useState({
    manufacturer: "",
    production_line: "",
    asset_tag: "",
    fixture_serial_number: "",
    lifecycle_status: "production",
    hold_reason: "",
  });
  const [nameDraft, setNameDraft] = useState({ category: "", fixture_number: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const parsed = useMemo(
    () =>
      parseFixtureNameParts(
        fixture.fixture_name || "",
        fixture.project_name || "",
        fixture.test_area || "",
        fixture.category || ""
      ),
    [fixture]
  );

  const displayCategory = parsed.category || fixture.category || defaultCategoryForTestArea(fixture.test_area) || "—";
  const displayNumber = parsed.fixtureNumber || "—";

  const startEdit = () => {
    setDraft({
      manufacturer: fixture.manufacturer || "",
      production_line: fixture.production_line || "",
      asset_tag: fixture.asset_tag || "",
      fixture_serial_number: fixture.fixture_serial_number || "",
      lifecycle_status: fixture.lifecycle_status || "production",
      hold_reason: fixture.hold_reason || "",
    });
    setError("");
    setEditing(true);
  };

  const startNameEdit = () => {
    setNameDraft({
      category: parsed.category || fixture.category || defaultCategoryForTestArea(fixture.test_area) || "",
      fixture_number: parsed.fixtureNumber || "",
    });
    setError("");
    setEditingName(true);
  };

  const previewName = composeFixtureName({
    projectName: fixture.project_name,
    testArea: fixture.test_area,
    category: nameDraft.category,
    fixtureNumber: nameDraft.fixture_number,
  });

  const save = async () => {
    if (isOnHold(draft.lifecycle_status) && !draft.hold_reason) {
      setError("Select a hold location: Warehouse, PM, or N/A.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await API.patch(`/fixtures/${fixture.fixture_id}/descriptors`, {
        manufacturer: draft.manufacturer.trim() || null,
        production_line: draft.production_line.trim() || null,
        asset_tag: draft.asset_tag.trim() || null,
        fixture_serial_number: draft.fixture_serial_number.trim() || null,
        lifecycle_status: draft.lifecycle_status || "production",
        hold_reason: isOnHold(draft.lifecycle_status) ? draft.hold_reason : null,
      });
      onUpdated?.(res.data);
      setEditing(false);
    } catch (err) {
      setError(err?.response?.data?.detail || "Failed to save.");
    } finally {
      setSaving(false);
    }
  };

  const saveName = async () => {
    const category = normalizeCategoryToken(nameDraft.category);
    const number = String(nameDraft.fixture_number || "").trim();
    if (!number) {
      setError("Fixture number is required.");
      return;
    }
    if (categoryRequiredForTestArea(fixture.test_area) && !category) {
      setError("Category is required (e.g. V3AD, V2AD, V4AE).");
      return;
    }
    const nextName = composeFixtureName({
      projectName: fixture.project_name,
      testArea: fixture.test_area,
      category,
      fixtureNumber: number,
    });
    if (!nextName) {
      setError("Could not build fixture name.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await API.patch(`/fixtures/${fixture.fixture_id}/descriptors`, {
        category: category || null,
        fixture_name: nextName,
      });
      onUpdated?.(res.data);
      setEditingName(false);
    } catch (err) {
      setError(err?.response?.data?.detail || "Failed to save name.");
    } finally {
      setSaving(false);
    }
  };

  const status = fixture.lifecycle_status || "production";
  const editFixtureUrl = `/dashboard/fixtures?tab=list&id=${fixture.fixture_id}`;

  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Fixture naming</p>
          {isAdmin && !editingName && (
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={startNameEdit}
                className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                Edit category / #
              </button>
              <Link
                to={editFixtureUrl}
                className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                Full edit (project / test area)
              </Link>
            </div>
          )}
        </div>

        {editingName ? (
          <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-800 dark:bg-blue-900/10">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Project Name" value={fixture.project_name} />
              <Field label="Test Area" value={fixture.test_area} />
            </div>
            <FixtureCategoryField
              testArea={fixture.test_area}
              value={nameDraft.category}
              onChange={(category) => setNameDraft((prev) => ({ ...prev, category }))}
            />
            <div>
              <label className="mb-2 block font-semibold text-gray-700 dark:text-gray-300">
                Fixture Number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={nameDraft.fixture_number}
                onChange={(e) => setNameDraft((prev) => ({ ...prev, fixture_number: e.target.value }))}
                className="w-full rounded-md border border-gray-300 p-3 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                placeholder="e.g., 01 or A01"
              />
              {previewName && (
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
                  Full Fixture Name:{" "}
                  <span className="font-semibold text-blue-600 dark:text-blue-400">{previewName}</span>
                </p>
              )}
            </div>
            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingName(false);
                  setError("");
                }}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveName}
                disabled={saving}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? "Saving…" : "Save name"}
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Project Name" value={fixture.project_name} />
              <Field label="Test Area" value={fixture.test_area} />
              <Field label="Category" value={displayCategory} highlight />
              <Field label="Fixture Number" value={displayNumber} highlight />
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              Full Fixture Name:{" "}
              <span className="font-semibold text-blue-600 dark:text-blue-400">
                {fixture.fixture_name}
              </span>
            </p>
          </div>
        )}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Status &amp; production</p>
          {isAdmin && !editing && (
            <button
              type="button"
              onClick={startEdit}
              className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
            >
              Edit
            </button>
          )}
        </div>

        {editing ? (
          <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/50 p-3 dark:border-blue-800 dark:bg-blue-900/10">
            <FixtureLifecycleFields
              lifecycleStatus={draft.lifecycle_status}
              holdReason={draft.hold_reason}
              onChange={(field, value) => setDraft((prev) => ({ ...prev, [field]: value }))}
            />
            <FixtureDescriptorFields
              layout="grid"
              manufacturer={draft.manufacturer}
              productionLine={draft.production_line}
              onChange={(name, value) => setDraft((prev) => ({ ...prev, [name]: value }))}
              labelClassName="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"
              inputClassName="w-full rounded-md border border-gray-300 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                Status
              </p>
              <span
                className={`inline-flex items-center rounded-md border px-2.5 py-1 text-sm font-semibold ${lifecycleBadgeClass(status)}`}
              >
                {lifecycleLabel(status)}
                {isOnHold(status) && fixture.hold_reason
                  ? ` · ${holdReasonLabel(fixture.hold_reason)}`
                  : ""}
              </span>
              {(isOnHold(status) || status === "development") && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                  {isOnHold(status) ? "On Hold" : "Development"} fixtures are not shown as PM overdue.
                </p>
              )}
            </div>
            <Field label="Manufacturer" value={fixture.manufacturer} highlight />
            <Field label="Production Line" value={fixture.production_line} highlight />
          </div>
        )}
      </div>

      <div>
        <p className="mb-2 text-sm font-semibold text-gray-800 dark:text-gray-100">Asset Descriptors</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {editing ? (
            <>
              <label>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  Asset Tag
                </span>
                <input
                  type="text"
                  value={draft.asset_tag}
                  maxLength={50}
                  onChange={(e) => setDraft((prev) => ({ ...prev, asset_tag: e.target.value }))}
                  className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
              </label>
              <label>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
                  Serial Number
                </span>
                <input
                  type="text"
                  value={draft.fixture_serial_number}
                  maxLength={50}
                  onChange={(e) => setDraft((prev) => ({ ...prev, fixture_serial_number: e.target.value }))}
                  className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
              </label>
            </>
          ) : (
            <>
              <Field label="Asset Tag" value={fixture.asset_tag} />
              <Field label="Serial Number" value={fixture.fixture_serial_number} />
            </>
          )}
        </div>
        {editing && (
          <div className="mt-3">
            {error && <p className="mb-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={save}
                disabled={saving}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
