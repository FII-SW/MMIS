import { useEffect, useMemo, useRef, useState } from "react";
import API from "../api";
import { apiErrorMessage } from "../utils/apiError";
import { categoriesForTestArea, isBuiltinCategory, mergeCategoryLists } from "../utils/categories";
import { categoryRequiredForTestArea, normalizeCategoryToken } from "../utils/fixtureNaming";
import { textMatchesSearch } from "../utils/searchText";

const INPUT_CLASS =
  "w-full p-3 border dark:border-gray-600 dark:bg-gray-700 dark:text-white border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors";

/**
 * Category picker shown after Test Area.
 * Admins can add new naming tokens (e.g. V3Ah) directly in the UI; they are saved for everyone.
 */
export default function FixtureCategoryField({
  testArea,
  value,
  onChange,
  disabled = false,
  required = null,
  showAddNew = true,
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(value || "");
  const [catalog, setCatalog] = useState([]);
  const [fromFixtures, setFromFixtures] = useState([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const ref = useRef(null);
  const isRequired = required ?? categoryRequiredForTestArea(testArea);

  const loadCategories = () =>
    API.get("/fixtures/descriptor-options")
      .then((res) => {
        setCatalog(res.data?.catalog_categories || res.data?.categories || []);
        setFromFixtures(res.data?.categories || []);
      })
      .catch(() => {});

  useEffect(() => {
    loadCategories();
  }, []);

  useEffect(() => {
    setSearch(value || "");
  }, [value]);

  useEffect(() => {
    const onDoc = (event) => {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const options = useMemo(
    () => mergeCategoryLists(categoriesForTestArea(testArea, catalog), fromFixtures),
    [testArea, catalog, fromFixtures]
  );
  const filtered = options.filter((opt) =>
    textMatchesSearch([opt], search)
  );
  const typed = normalizeCategoryToken(search);
  const isNewCategory =
    Boolean(typed) && !options.some((opt) => opt.toLowerCase() === typed.toLowerCase());

  const commit = (raw) => {
    const next = normalizeCategoryToken(raw);
    onChange(next);
    setSearch(next);
    setOpen(false);
  };

  const openAddModal = (seed = "") => {
    setError("");
    setNewCategoryName(normalizeCategoryToken(seed || search));
    setShowAddModal(true);
    setOpen(false);
  };

  const handleSaveNewCategory = async () => {
    const name = normalizeCategoryToken(newCategoryName);
    if (!name) {
      setError("Enter a category name (e.g. V3Ah).");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await API.post("/fixtures/categories", { name });
      const saved = res.data?.name || name;
      setCatalog(res.data?.categories || mergeCategoryLists(catalog, [saved]));
      setFromFixtures(res.data?.all_options || mergeCategoryLists(fromFixtures, [saved]));
      commit(saved);
      setShowAddModal(false);
      setNewCategoryName("");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not add category."));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCategory = async (name, event) => {
    event.stopPropagation();
    if (isBuiltinCategory(name)) {
      alert("Built-in categories cannot be removed.");
      return;
    }
    if (!window.confirm(`Remove “${name}” from the shared category list?\n\nExisting fixtures keep their names.`)) {
      return;
    }
    try {
      const res = await API.delete(`/fixtures/categories/${encodeURIComponent(name)}`);
      setCatalog(res.data?.categories || catalog.filter((c) => c.toLowerCase() !== name.toLowerCase()));
      setFromFixtures(res.data?.all_options || fromFixtures);
      if ((value || "").toLowerCase() === name.toLowerCase()) {
        onChange("");
        setSearch("");
      }
    } catch (err) {
      alert(apiErrorMessage(err, "Could not remove category."));
    }
  };

  return (
    <div className="relative" ref={ref}>
      <label className="mb-2 block font-semibold text-gray-700 dark:text-gray-300">
        Category{" "}
        {isRequired ? (
          <span className="text-red-500">*</span>
        ) : (
          <span className="font-normal text-gray-500">(optional)</span>
        )}
      </label>
      <input
        type="text"
        value={search}
        disabled={disabled || !testArea}
        onChange={(e) => {
          setSearch(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          const next = normalizeCategoryToken(search);
          if (next !== (value || "")) onChange(next);
          setSearch(next);
        }}
        placeholder={testArea ? "e.g. V3AD, V2AD, V4AE — or add a new one" : "Select a test area first"}
        maxLength={40}
        className={`${INPUT_CLASS} disabled:opacity-70`}
      />
      {open && testArea && !disabled && (
        <div className="dropdown-menu absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border-2 border-gray-200 bg-white shadow-xl transition-colors dark:border-gray-600 dark:bg-gray-700">
          {showAddNew && isNewCategory && (
            <div
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => openAddModal(typed)}
              className="flex cursor-pointer items-center gap-2 border-b border-gray-200 p-3 font-semibold text-green-600 transition-colors hover:bg-green-50 dark:border-gray-600 dark:text-green-400 dark:hover:bg-green-900/20"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
              </svg>
              Add “{typed}” as new category
            </div>
          )}
          {filtered.length > 0 ? (
            filtered.map((opt) => (
              <div
                key={opt}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commit(opt)}
                className={`group flex cursor-pointer items-center justify-between p-2 text-gray-700 transition-colors hover:bg-blue-50 dark:text-gray-300 dark:hover:bg-gray-600 ${
                  value === opt ? "bg-blue-50 dark:bg-blue-900/30" : ""
                }`}
              >
                <span>{opt}</span>
                {showAddNew && !isBuiltinCategory(opt) && catalog.some((c) => c.toLowerCase() === opt.toLowerCase()) && (
                  <button
                    type="button"
                    title="Remove from shared list"
                    onClick={(e) => handleDeleteCategory(opt, e)}
                    className="rounded p-1 text-red-500 opacity-0 transition-opacity hover:bg-red-100 group-hover:opacity-100 dark:text-red-400 dark:hover:bg-red-900/20"
                  >
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                      />
                    </svg>
                  </button>
                )}
              </div>
            ))
          ) : !isNewCategory ? (
            <div className="p-2 text-gray-500 dark:text-gray-400">
              {showAddNew ? (
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => openAddModal("")}
                  className="font-semibold text-green-600 hover:underline dark:text-green-400"
                >
                  + Add a new category
                </button>
              ) : (
                "No categories found"
              )}
            </div>
          ) : null}
          {showAddNew && !isNewCategory && filtered.length > 0 && (
            <div
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => openAddModal("")}
              className="cursor-pointer border-t border-gray-200 p-2 text-sm font-semibold text-green-600 transition-colors hover:bg-green-50 dark:border-gray-600 dark:text-green-400 dark:hover:bg-green-900/20"
            >
              + Add a new category
            </div>
          )}
        </div>
      )}
      <p className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">
        Controls the middle name token. Example: Bondi Beach_FBT_
        <span className="font-semibold">V3AD</span>_01. Use <span className="font-semibold">Add</span> to save a
        new category for everyone.
      </p>

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="mx-4 w-full max-w-md rounded-lg bg-white p-6 shadow-xl transition-colors dark:bg-gray-800">
            <h3 className="mb-2 text-xl font-bold text-gray-800 dark:text-gray-200">Add category</h3>
            <p className="mb-4 text-sm text-gray-600 dark:text-gray-400">
              Saved for all users. Used in fixture names like Bondi Beach_FBT_<b>V3Ah</b>_01.
            </p>
            <input
              type="text"
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="e.g. V3Ah"
              maxLength={40}
              autoFocus
              className="mb-2 w-full rounded-md border border-gray-300 p-3 transition-colors focus:border-transparent focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSaveNewCategory();
              }}
            />
            {error && <p className="mb-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
            <div className="mt-2 flex justify-end gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setShowAddModal(false);
                  setNewCategoryName("");
                  setError("");
                }}
                className="rounded bg-gray-200 px-4 py-2 text-gray-700 transition-colors hover:bg-gray-300 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-gray-600"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveNewCategory}
                className="rounded bg-green-600 px-4 py-2 text-white transition-colors hover:bg-green-700 disabled:opacity-60 dark:bg-green-700 dark:hover:bg-green-600"
              >
                {saving ? "Saving…" : "Add category"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
