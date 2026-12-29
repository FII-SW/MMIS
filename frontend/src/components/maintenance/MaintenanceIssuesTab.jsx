import { useCallback, useEffect, useMemo, useState } from "react";
import API from "../../api";
import PMIssuesList from "./PMIssuesList";
import useStickyState from "./useStickyState";
import { fixtureMatchesSearch } from "../../utils/fixtureSearch";

const STATUS_OPTIONS = [
  { id: "open", label: "Open" },
  { id: "resolved", label: "Fixed" },
  { id: "all", label: "All" },
];

export default function MaintenanceIssuesTab({ onCountChange }) {
  const [status, setStatus] = useStickyState("mmis:pm-issues:status", "open");
  const [search, setSearch] = useState("");
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    return API.get("/maintenance/issues", { params: { status } })
      .then((res) => setIssues(res.data || []))
      .catch((err) => {
        console.error("Error loading PM issues:", err);
        setError("Failed to load PM issues.");
      })
      .finally(() => setLoading(false));
  }, [status]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return issues;
    return issues.filter((issue) =>
      fixtureMatchesSearch(
        {
          fixture_name: issue.fixture_name,
          project_name: issue.project_name,
          test_area: issue.test_area,
          production_line: issue.production_line,
          description: `${issue.task || ""} ${issue.found_by || ""}`,
        },
        search
      )
    );
  }, [issues, search]);

  const handleResolved = (issue, info = {}) => {
    const name = issue.fixture_name || "Fixture";
    setSaved(
      info.notified
        ? `${name}: issue fixed and tracked. Super Admins and the people on this fixture were notified.`
        : `${name}: issue fixed and tracked.`
    );
    if (status === "open") {
      setIssues((prev) => prev.filter((i) => i.issue_id !== issue.issue_id));
      onCountChange?.(-1);
    } else {
      load();
      onCountChange?.(-1);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border-l-4 border-orange-500 bg-orange-50 p-4 text-sm text-orange-900 dark:bg-orange-900/20 dark:text-orange-200">
        A failed task stays in PM history. The issue stays open until someone marks it fixed or a later PM passes that task. Super Admins and the people on the fixture are notified when it opens and when it is fixed.
      </div>
      {saved && (
        <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200" role="status">
          {saved}
        </p>
      )}

      <div className="flex flex-col gap-2 rounded-xl border bg-white p-3 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:flex-row sm:items-center">
        <div className="flex gap-2">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatus(opt.id)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                status === opt.id
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-300"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search fixture, task, project, line…"
          className="flex-1 rounded-lg border border-gray-300 bg-white p-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
        />
      </div>

      {error && <p className="text-center text-sm text-red-600 dark:text-red-400">{error}</p>}

      <div className="overflow-hidden rounded-xl border bg-white shadow-md dark:border-gray-700 dark:bg-gray-800">
        {loading ? (
          <p className="px-4 py-6 text-center text-sm text-gray-500 dark:text-gray-400">Loading issues…</p>
        ) : (
          <PMIssuesList
            issues={visible}
            showFixture
            onResolved={handleResolved}
            emptyText={status === "open" ? "No open issues. Every failed task has been fixed. ✅" : "No issues found."}
          />
        )}
      </div>
    </div>
  );
}
