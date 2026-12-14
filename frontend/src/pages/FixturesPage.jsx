import { useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { smartBack } from "../utils/navigation";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import FixturesListTab from "../components/fixtures/FixturesListTab";
import FixturesCustomizeTab from "../components/fixtures/FixturesCustomizeTab";
import RestockNewFixturePage from "./RestockNewFixturePage";
import RestockEditFixturePage from "./RestockEditFixturePage";
const TABS = [
  { id: "list", label: "Browse & Edit" },
  { id: "add", label: "Add fixture" },
  { id: "customize", label: "Customize" },
];

export default function FixturesPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabId = searchParams.get("tab") || "list";
  const editId = searchParams.get("id");
  const listProject = searchParams.get("project") || "";
  const listTestArea = searchParams.get("test_area") || "";
  const listSearch = searchParams.get("q") || "";
  const active = TABS.find((tab) => tab.id === tabId) || TABS[0];

  const setTab = (id, extra = {}) => {
    // Keep Browse & Edit filters across edit/add/customize so bulk edits stay in context.
    const next = {
      tab: id,
      project: listProject || undefined,
      test_area: listTestArea || undefined,
      q: listSearch || undefined,
      ...extra,
    };
    Object.keys(next).forEach((key) => {
      if (next[key] == null || next[key] === "") delete next[key];
    });
    setSearchParams(next, { replace: true });
  };

  const setListFilters = ({ project, testArea, q }) => {
    setTab("list", {
      id: editId || undefined,
      project: project || undefined,
      test_area: testArea || undefined,
      q: q || undefined,
    });
  };

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />
      <PageHeaderWithBack title="Fixtures" onBack={() => smartBack(navigate, location)} />

      <div className="mx-auto max-w-7xl space-y-4 px-4 pb-10 sm:px-8">
        <p className="text-sm text-gray-600 dark:text-gray-400">
          Add, edit, and customize fixture records. PM checklists stay under{" "}
          <button
            type="button"
            className="font-semibold text-blue-700 hover:underline dark:text-blue-300"
            onClick={() => navigate("/dashboard/maintenance")}
          >
            Fixture Maintenance → PM by project
          </button>
          .
        </p>

        <div className="flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 shadow-sm dark:border-gray-700 dark:bg-gray-800">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTab(tab.id)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                tab.id === active.id && !(active.id === "list" && editId)
                  ? "bg-blue-600 text-white shadow dark:bg-blue-700"
                  : "text-gray-700 hover:bg-blue-50 hover:text-blue-600 dark:text-gray-300 dark:hover:bg-gray-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {editId ? (
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Edit fixture</h2>
              <button
                type="button"
                onClick={() => setTab("list")}
                className="text-sm font-semibold text-blue-700 hover:underline dark:text-blue-300"
              >
                Back to list
              </button>
            </div>
            <RestockEditFixturePage
              key={editId}
              embedded
              fixtureId={editId}
              onBack={() => setTab("list")}
              onSuccess={() => setTab("list")}
            />
          </div>
        ) : active.id === "add" ? (
          <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800 sm:p-6">
            <h2 className="mb-4 text-lg font-semibold text-gray-900 dark:text-gray-100">Add fixture</h2>
            <RestockNewFixturePage
              embedded
              onBack={() => setTab("list")}
              onSuccess={() => setTab("list")}
            />
          </div>
        ) : active.id === "customize" ? (
          <FixturesCustomizeTab
            initialProject={searchParams.get("project") || ""}
            initialTestArea={searchParams.get("test_area") || ""}
          />
        ) : (
          <FixturesListTab
            projectFilter={listProject || "all"}
            areaFilter={listTestArea || "all"}
            search={listSearch}
            onFiltersChange={setListFilters}
            onEdit={(id) => setTab("list", { id: String(id) })}
            onCustomize={({ project, testArea }) =>
              setTab("customize", {
                project: project || undefined,
                test_area: testArea || undefined,
              })
            }
          />
        )}
      </div>
    </div>
  );
}
