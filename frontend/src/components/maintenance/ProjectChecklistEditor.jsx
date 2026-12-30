import { useEffect, useState } from "react";
import API from "../../api";
import { apiErrorMessage } from "../../utils/apiError";

const FIELD =
  "w-full rounded-md border border-gray-300 p-2 text-sm dark:border-gray-600 dark:bg-gray-700 dark:text-white";
const BUTTON_SMALL =
  "rounded-md border border-gray-300 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-100 disabled:opacity-60 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700";

const emptyTask = () => ({ id: "", task: "" });
const emptySection = () => ({ name: "", items: [emptyTask()] });

function cloneChecklist(checklist) {
  const sections = (checklist.sections || []).length
    ? checklist.sections
    : (checklist.items || []).length
      ? [{ name: "Tasks", items: checklist.items }]
      : [emptySection()];
  return {
    title: checklist.title || "",
    description: checklist.description || "",
    summary: checklist.summary || "",
    reference: checklist.reference || "",
    note: checklist.note || "",
    sections: sections.map((section) => ({
      name: section.name || "",
      items: (section.items || []).map((item) => ({ id: item.id || "", task: item.task || "" })),
    })),
  };
}

function move(list, index, direction) {
  const next = [...list];
  const target = index + direction;
  if (target < 0 || target >= next.length) return list;
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export default function ProjectChecklistEditor({ fixture, pmType, checklist, onSaved, onCancel }) {
  const [draft, setDraft] = useState(() => cloneChecklist(checklist));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const project = fixture.project_name || "";
  const testArea = fixture.test_area || "";

  useEffect(() => {
    setDraft(cloneChecklist(checklist));
  }, [checklist]);

  const updateSection = (index, patch) =>
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((section, i) => (i === index ? { ...section, ...patch } : section)),
    }));

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await API.put(`/maintenance/project-checklists/${pmType}`, {
        fixture_id: fixture.fixture_id,
        project_name: project,
        test_area: testArea,
        ...draft,
        reference: draft.reference || null,
      });
      onSaved?.(res.data);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not save the checklist."));
    } finally {
      setSaving(false);
    }
  };

  const reset = async () => {
    if (!checklist.customized) return;
    if (
      !window.confirm(
        `Use the shared checklist again for every ${project} ${testArea} fixture?`
      )
    ) {
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await API.delete(`/maintenance/project-checklists/${pmType}`, {
        params: { fixture_id: fixture.fixture_id, project, test_area: testArea },
      });
      onSaved?.(res.data);
    } catch (err) {
      setError(apiErrorMessage(err, "Could not restore the shared checklist."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/20">
        <p className="text-sm font-semibold text-blue-900 dark:text-blue-200">
          Edit {checklist.label || "PM"} checklist
        </p>
        <p className="mt-0.5 text-xs text-blue-800 dark:text-blue-300">
          Save this list for every {project} {testArea} fixture. Other projects and test areas keep their own list.
        </p>
      </div>

      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
          {error}
        </p>
      )}

      <label className="block text-sm">
        <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Title</span>
        <input
          className={FIELD}
          value={draft.title}
          maxLength={200}
          onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
        />
      </label>
      <label className="block text-sm">
        <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Summary shown above the tasks</span>
        <textarea
          className={`${FIELD} min-h-[70px]`}
          value={draft.summary}
          maxLength={1000}
          onChange={(e) => setDraft((prev) => ({ ...prev, summary: e.target.value }))}
        />
      </label>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Description</span>
          <input
            className={FIELD}
            value={draft.description}
            maxLength={300}
            onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Reference (optional)</span>
          <input
            className={FIELD}
            value={draft.reference}
            maxLength={300}
            onChange={(e) => setDraft((prev) => ({ ...prev, reference: e.target.value }))}
          />
        </label>
      </div>
      <label className="block text-sm">
        <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Note under the tasks</span>
        <textarea
          className={`${FIELD} min-h-[70px]`}
          value={draft.note}
          maxLength={2000}
          onChange={(e) => setDraft((prev) => ({ ...prev, note: e.target.value }))}
        />
      </label>

      {draft.sections.map((section, sectionIndex) => (
        <div key={sectionIndex} className="rounded-lg border border-gray-200 dark:border-gray-700">
          <div className="flex flex-wrap items-center gap-2 border-b border-gray-200 bg-gray-50 p-2 dark:border-gray-700 dark:bg-gray-900/40">
            <input
              className={`${FIELD} min-w-[12rem] flex-1`}
              value={section.name}
              maxLength={80}
              placeholder="Section name"
              onChange={(e) => updateSection(sectionIndex, { name: e.target.value })}
            />
            <button type="button" className={BUTTON_SMALL} onClick={() => setDraft((prev) => ({ ...prev, sections: move(prev.sections, sectionIndex, -1) }))}>
              Up
            </button>
            <button type="button" className={BUTTON_SMALL} onClick={() => setDraft((prev) => ({ ...prev, sections: move(prev.sections, sectionIndex, 1) }))}>
              Down
            </button>
            <button
              type="button"
              className={BUTTON_SMALL}
              disabled={draft.sections.length === 1}
              onClick={() => setDraft((prev) => ({ ...prev, sections: prev.sections.filter((_, i) => i !== sectionIndex) }))}
            >
              Remove section
            </button>
          </div>
          <ul className="divide-y divide-gray-100 dark:divide-gray-700">
            {section.items.map((item, itemIndex) => (
              <li key={item.id || `new-${sectionIndex}-${itemIndex}`} className="flex items-start gap-2 p-2">
                <textarea
                  className={`${FIELD} min-h-[42px] flex-1`}
                  value={item.task}
                  maxLength={500}
                  placeholder="Task"
                  onChange={(e) =>
                    updateSection(sectionIndex, {
                      items: section.items.map((row, i) => (i === itemIndex ? { ...row, task: e.target.value } : row)),
                    })
                  }
                />
                <div className="flex shrink-0 flex-col gap-1">
                  <button
                    type="button"
                    className={BUTTON_SMALL}
                    onClick={() => updateSection(sectionIndex, { items: move(section.items, itemIndex, -1) })}
                  >
                    Up
                  </button>
                  <button
                    type="button"
                    className={BUTTON_SMALL}
                    onClick={() => updateSection(sectionIndex, { items: move(section.items, itemIndex, 1) })}
                  >
                    Down
                  </button>
                  <button
                    type="button"
                    className={BUTTON_SMALL}
                    disabled={section.items.length === 1}
                    onClick={() =>
                      updateSection(sectionIndex, { items: section.items.filter((_, i) => i !== itemIndex) })
                    }
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="p-2">
            <button
              type="button"
              className={BUTTON_SMALL}
              onClick={() => updateSection(sectionIndex, { items: [...section.items, emptyTask()] })}
            >
              + Add task
            </button>
          </div>
        </div>
      ))}

      <div className="flex flex-wrap justify-between gap-2">
        <button
          type="button"
          className={BUTTON_SMALL}
          onClick={() => setDraft((prev) => ({ ...prev, sections: [...prev.sections, emptySection()] }))}
        >
          + Add section
        </button>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON_SMALL} disabled={saving} onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={BUTTON_SMALL} disabled={saving || !checklist.customized} onClick={reset}>
            Use shared list
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={save}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save checklist"}
          </button>
        </div>
      </div>
    </div>
  );
}
