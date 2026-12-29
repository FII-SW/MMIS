// src/pages/RequestProjectPage.jsx
import { useNavigate, useLocation } from "react-router-dom";
import { smartBack } from "../utils/navigation";
import { useState, useEffect } from "react";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import { getProjects } from "../utils/projects";
import { projectRequiresTestArea } from "../utils/inventoryRules";
import { normalizeProjectName } from "../utils/icProgramming";
import { soleTestAreaForProject } from "../utils/testAreas";
import { textMatchesSearch } from "../utils/searchText";

export default function RequestProjectPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchInput, setSearchInput] = useState("");
  const [projects, setProjects] = useState(getProjects());

  useEffect(() => {
    const handleProjectsUpdate = () => {
      setProjects(getProjects());
    };

    window.addEventListener("projectsUpdated", handleProjectsUpdate);
    window.addEventListener("storage", handleProjectsUpdate);

    return () => {
      window.removeEventListener("projectsUpdated", handleProjectsUpdate);
      window.removeEventListener("storage", handleProjectsUpdate);
    };
  }, []);

  const filteredProjects = projects.filter((project) => textMatchesSearch([project], searchInput));

  const handleProjectClick = (project) => {
    const name = normalizeProjectName(project);
    const soleArea = soleTestAreaForProject(name);
    if (soleArea) {
      navigate(
        `/dashboard/request/search?project=${encodeURIComponent(name)}&test_area=${encodeURIComponent(soleArea)}`
      );
      return;
    }
    if (!projectRequiresTestArea(name)) {
      navigate(`/dashboard/request/search?project=${encodeURIComponent(name)}`);
    } else {
      navigate(`/dashboard/request/test-area?project=${encodeURIComponent(name)}`);
    }
  };

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />

      <PageHeaderWithBack title="Request" onBack={() => smartBack(navigate, location)} />

      <div className="mx-auto max-w-5xl px-4 pb-6 sm:px-6">
        <p className="mb-3 text-center text-base font-semibold text-gray-700 dark:text-gray-300">
          Select project
        </p>

        <input
          type="text"
          placeholder="Search projects"
          aria-label="Search projects"
          className="mb-4 w-full rounded-lg border-2 border-gray-300 bg-white px-3 py-2.5 text-sm shadow-sm transition-all dark:border-gray-600 dark:bg-gray-800 dark:text-white"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {filteredProjects.length === 0 ? (
            <div className="col-span-full py-6 text-center text-sm text-gray-500 dark:text-gray-400">
              <p>No projects found matching &quot;{searchInput}&quot;</p>
            </div>
          ) : (
            filteredProjects.map((p) => (
              <button
                type="button"
                key={p}
                onClick={() => handleProjectClick(p)}
                className="flex min-h-[3.75rem] items-center justify-center rounded-xl border border-gray-200 bg-white px-3 py-3.5 text-center text-sm font-semibold leading-snug text-gray-800 shadow-sm transition-all hover:border-blue-300 hover:bg-blue-50 hover:shadow dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:border-blue-700 dark:hover:bg-gray-700"
              >
                <span className="line-clamp-2">{p}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
