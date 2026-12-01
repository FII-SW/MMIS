import { useEffect, useMemo, useState } from "react";
import API from "../../api";
import ProjectSelector from "../ProjectSelector";
import BulkDescriptorEditor from "../maintenance/BulkDescriptorEditor";
import { apiErrorMessage } from "../../utils/apiError";
import { testAreasForProject } from "../../utils/testAreas";

export default function FixturesCustomizeTab({ initialProject = "", initialTestArea = "" }) {
  const [project, setProject] = useState(initialProject || "");
  const [testArea, setTestArea] = useState(initialTestArea || "");
  const [fixtures, setFixtures] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [savedMessage, setSavedMessage] = useState("");

  const areas = useMemo(() => testAreasForProject(project), [project]);

  useEffect(() => {
    if (initialProject) setProject(initialProject);
    if (initialTestArea) setTestArea(initialTestArea);
  }, [initialProject, initialTestArea]);

  const load = async () => {
    if (!project) {
      setError("Select a project first.");
      return;
    }
    setLoading(true);
    setError("");
    setSavedMessage("");
    setEditing(false);
    try {
      const params = { project };
      if (testArea) params.test_area = testArea;
      const res = await API.get("/fixtures/filter", { params });
      setFixtures(res.data || []);
      if ((res.data || []).length) setEditing(true);
      else setError("No fixtures found for that project / test area.");
    } catch (err) {
      setFixtures([]);
      setError(apiErrorMessage(err, "Could not load fixtures."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800">
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Customize fixtures</h2>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Update manufacturer, production line, asset tag, serial, and status in bulk for a project /
          test area.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Project
            </label>
            <ProjectSelector
              value={project}
              onChange={(e) => {
                setProject(e.target.value);
                setTestArea("");
                setFixtures([]);
                setEditing(false);
              }}
              placeholder="Select project"
              showAddNew={false}
              className="w-full rounded-md border border-gray-300 p-2.5 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Test area (optional)
            </label>
            <select
              value={testArea}
              onChange={(e) => {
                setTestArea(e.target.value);
                setFixtures([]);
                setEditing(false);
              }}
              className="w-full rounded-md border border-gray-300 p-2.5 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
            >
              <option value="">All areas in project</option>
              {areas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-4">
          <button
            type="button"
            disabled={loading || !project}
            onClick={load}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {loading ? "Loading…" : "Load fixtures"}
          </button>
        </div>
        {error && (
          <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>
        )}
        {savedMessage && (
          <p className="mt-3 text-sm text-green-700 dark:text-green-400">{savedMessage}</p>
        )}
      </div>

      {editing && (
        <BulkDescriptorEditor
          fixtures={fixtures}
          onClose={() => setEditing(false)}
          onSaved={async (updates) => {
            setSavedMessage(
              `Saved fixture info for ${updates.length} fixture${updates.length === 1 ? "" : "s"}.`
            );
            setEditing(false);
            await load();
          }}
        />
      )}
    </div>
  );
}
