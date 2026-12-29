// src/pages/RestockProjectPage.jsx
import { useNavigate, useLocation } from "react-router-dom";
import { smartBack } from "../utils/navigation";
import { useEffect, useState } from "react";
import { hasAdminAccess } from "../utils/auth";
import AccessDenied from "../components/AccessDenied";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import { getProjects } from "../utils/projects";
import { projectRequiresTestArea } from "../utils/inventoryRules";
import { normalizeProjectName } from "../utils/icProgramming";
import { soleTestAreaForProject } from "../utils/testAreas";
import { textMatchesSearch } from "../utils/searchText";

export default function RestockProjectPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [accessLevel, setAccessLevel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [searchInput, setSearchInput] = useState("");
  const [projects, setProjects] = useState(getProjects());

  //Load access level from token
  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      try {
        const payload = JSON.parse(atob(token.split(".")[1]));
        // Token stores access level as "role" field
        setAccessLevel(hasAdminAccess(payload.role) ? "admin" : payload.role);
      } catch (err) {
        console.error("Error decoding token:", err);
      }
    }
    setLoading(false);
  }, []);

  // Reload projects when component mounts or when projects are updated
  useEffect(() => {
    const handleProjectsUpdate = () => {
      setProjects(getProjects());
    };

    // Listen for custom event and storage changes
    window.addEventListener('projectsUpdated', handleProjectsUpdate);
    window.addEventListener('storage', handleProjectsUpdate);

    return () => {
      window.removeEventListener('projectsUpdated', handleProjectsUpdate);
      window.removeEventListener('storage', handleProjectsUpdate);
    };
  }, []);

  // Check if user is admin
  if (loading) {
    return (
      <PageLoadingState title="Restock" onBack={() => smartBack(navigate, location)} />
    );
  }

  if (accessLevel !== "admin") {
    return <AccessDenied feature="the Restock feature" backTo="/dashboard" />;
  }

  // Filter projects based on search input
  const filteredProjects = projects.filter((project) =>
    textMatchesSearch([project], searchInput)
  );

  const handleProjectClick = (project) => {
    const name = normalizeProjectName(project);
    const soleArea = soleTestAreaForProject(name);
    if (soleArea) {
      navigate(
        `/dashboard/restock/items?project=${encodeURIComponent(name)}&test_area=${encodeURIComponent(soleArea)}`
      );
      return;
    }
    if (!projectRequiresTestArea(name)) {
      navigate(`/dashboard/restock/items?project=${encodeURIComponent(name)}`);
    } else {
      navigate(`/dashboard/restock/test-area?project=${encodeURIComponent(name)}`);
    }
  };

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />

      <PageHeaderWithBack title="Restock" onBack={() => smartBack(navigate, location)} />

      <div className="mx-auto max-w-5xl px-4 pb-6 sm:px-6">
        <p className="mb-3 text-center text-base font-semibold text-gray-700 dark:text-gray-300">
          Select project
        </p>

        <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            placeholder="Search projects"
            aria-label="Search projects"
            className="w-full flex-1 rounded-lg border-2 border-gray-300 bg-white px-3 py-2.5 text-sm shadow-sm transition-all dark:border-gray-600 dark:bg-gray-800 dark:text-white"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <button
            type="button"
            onClick={() => navigate("/dashboard/restock/project/add-new")}
            className="shrink-0 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow transition-colors hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-600"
          >
            Add New Stock
          </button>
        </div>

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

