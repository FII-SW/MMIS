// src/components/Layout.jsx
import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import Header from "./Header";
import PagePath from "./PagePath";
import HelpAssistant from "./HelpAssistant";
import CommandPalette from "./CommandPalette";
import UpdateBanner from "./UpdateBanner";
import { LayoutProvider } from "../contexts/LayoutContext";
import { useNotifications } from "../contexts/NotificationContext";
import PMAssignmentBanner from "./maintenance/PMAssignmentBanner";

import { decodeToken, hasAdminAccess, isSuperAdminRole, isViewerRole } from "../utils/auth";

function getRoleFromToken() {
  const token = localStorage.getItem("token");
  if (!token) return null;
  const payload = decodeToken(token);
  return payload?.role || null;
}

export default function Layout({ children }) {
  const location = useLocation();

  /** Full-width content: no left nav (e.g. Activity History needs horizontal space on laptops). */
  const hideSidebar = location.pathname === "/dashboard/activity";

  // Check if a path is active
  const isActive = (path) => {
    if (path === "/dashboard") {
      // For dashboard, only match exact path
      return location.pathname === "/dashboard" || location.pathname === "/dashboard/";
    }
    // For other paths, check if current path starts with the link path
    return location.pathname.startsWith(path);
  };

  const isChildActive = (child) => {
    const path = location.pathname.replace(/\/+$/, "");
    const [childPath] = child.path.split("?");
    const tab = new URLSearchParams(location.search).get("tab");
    if (path === childPath && child.tab !== undefined) {
      return child.tab ? tab === child.tab : !child.notTabs.includes(tab);
    }
    return path === childPath || (child.match || []).some((prefix) => path.startsWith(prefix));
  };

  const { serverItems } = useNotifications();
  const newAssignments = serverItems.filter((n) => !n.read && n.kind === "pm_assignment").length;

  const [openGroups, setOpenGroups] = useState({});

  const navItems = useMemo(() => {
    const role = getRoleFromToken();
    const isAdmin = hasAdminAccess(role);
    const viewer = isViewerRole(role);
    const base = [
      { path: "/dashboard", label: "Dashboard" },
      ...(viewer
        ? []
        : [
            { path: "/dashboard/request", label: "Request" },
            { path: "/dashboard/return", label: "Return" },
          ]),
      ...(isAdmin ? [{ path: "/dashboard/restock", label: "Restock" }] : []),
      { path: "/dashboard/alerts", label: "Low Stock" },
      { path: "/dashboard/reports", label: "Reports" },
      { path: "/dashboard/activity", label: "Activity History" },
      { path: "/dashboard/tickets", label: "Tickets" },
      { path: "/dashboard/documents", label: "Documents" },
      { path: "/dashboard/servers", label: "Servers" },
      // Calibration lives under Keysight fixtures (Fixture Maintenance), not as a sidebar item.
      // Inventory vs PM kept separate so the sidebar stays simple.
      ...(isAdmin ? [{ path: "/dashboard/fixtures", label: "Fixtures" }] : []),
      {
        path: "/dashboard/maintenance",
        label: "Fixture Maintenance",
        children: [
          {
            path: "/dashboard/maintenance",
            label: "PM by project",
            match: [
              "/dashboard/maintenance/test-area",
              "/dashboard/maintenance/work",
              "/dashboard/maintenance/fixture",
            ],
          },
          {
            // Opens My PMs for editors; My PMs is a tab inside the dashboard page.
            path: viewer
              ? "/dashboard/maintenance/dashboard"
              : "/dashboard/maintenance/dashboard?tab=mine",
            label: "PM Dashboard",
            match: ["/dashboard/maintenance/dashboard"],
            badgeKey: viewer ? undefined : "assignments",
          },
        ],
      },
    ];
    if (isAdmin) {
      base.push({ path: "/dashboard/transfer", label: "Transfer" });
    }
    if (isSuperAdminRole(role)) {
      base.push({ path: "/dashboard/super-admin", label: "Super Admin" });
    }
    return base;
  }, [location.pathname]);

  return (
    <LayoutProvider value={true}>
      <div className="flex h-screen bg-transparent transition-colors">
      {!hideSidebar && (
        <aside className="flex h-full w-52 shrink-0 flex-col overflow-y-auto bg-white p-3 shadow-md transition-colors dark:bg-gray-800 2xl:w-64 2xl:p-6 short:py-2">
          <Link
            to="/dashboard"
            className="mb-3 block text-xl font-bold text-blue-600 transition-colors hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 2xl:mb-6 2xl:text-2xl short:mb-2"
          >
            MMIS
          </Link>

          <nav className="space-y-0.5 text-sm 2xl:space-y-2 2xl:text-base short:space-y-0.5">
            {navItems.map((item) => {
              if (item.children) {
                const childActive = item.children.map(isChildActive);
                const inGroup = childActive.some(Boolean);
                const open = openGroups[item.label] ?? inGroup;
                return (
                  <div key={item.label}>
                    <div
                      className={`flex items-center rounded-lg transition-all duration-200 ${
                        inGroup
                          ? "bg-blue-50 font-semibold text-blue-700 dark:bg-gray-700 dark:text-blue-300"
                          : "text-gray-700 hover:bg-blue-50 hover:text-blue-600 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-blue-400"
                      }`}
                    >
                      <Link to={item.path} className="flex-1 px-4 py-2.5 leading-tight 2xl:py-3 short:py-2">
                        {item.label}
                      </Link>
                      <button
                        type="button"
                        onClick={() => setOpenGroups((prev) => ({ ...prev, [item.label]: !open }))}
                        aria-expanded={open}
                        aria-label={`${open ? "Hide" : "Show"} ${item.label} pages`}
                        className="mr-1 rounded-md p-2 hover:bg-blue-100 dark:hover:bg-gray-600"
                      >
                        <svg
                          className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                          aria-hidden
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                    </div>
                    {open && (
                      <div className="ml-4 mt-1 space-y-1 border-l-2 border-blue-100 pl-2 dark:border-gray-700">
                        {item.children.map((child, index) => (
                          <Link
                            key={child.label}
                            to={child.path}
                            className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition-all duration-200 short:py-1.5 ${
                              childActive[index]
                                ? "bg-blue-600 font-semibold text-white shadow-md dark:bg-blue-700"
                                : "text-gray-700 hover:bg-blue-50 hover:text-blue-600 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-blue-400"
                            }`}
                          >
                            {child.label}
                            {child.badgeKey === "assignments" && newAssignments > 0 && (
                              <span
                                className="min-w-[1.25rem] rounded-full bg-red-500 px-1.5 py-0.5 text-center text-[10px] font-bold leading-none text-white"
                                title={`${newAssignments} new assignment${newAssignments === 1 ? "" : "s"}`}
                              >
                                {newAssignments}
                              </span>
                            )}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              }
              const active = isActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`block rounded-lg px-4 py-2.5 transition-all duration-200 2xl:py-3 short:py-2 ${
                    active
                      ? "bg-blue-600 dark:bg-blue-700 text-white font-semibold shadow-md"
                      : "text-gray-700 dark:text-gray-300 hover:bg-blue-50 dark:hover:bg-gray-700 hover:text-blue-600 dark:hover:text-blue-400"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
          {isViewerRole(getRoleFromToken()) && (
            <p className="mt-4 rounded-lg bg-gray-100 px-3 py-2 text-xs text-gray-600 dark:bg-gray-700 dark:text-gray-300">
              👁 View-only access. Ask your Super Admin if you need to request items or record PMs.
            </p>
          )}
          <div className="mt-auto border-t border-gray-200 pt-3 dark:border-gray-700">
            <Link
              to="/dashboard/how-it-works"
              className={`block rounded-lg px-4 py-2.5 text-sm font-semibold leading-tight transition ${
                location.pathname.startsWith("/dashboard/how-it-works")
                  ? "bg-blue-600 text-white shadow-md"
                  : "text-gray-700 hover:bg-blue-50 hover:text-blue-600 dark:text-gray-300 dark:hover:bg-gray-700 dark:hover:text-blue-400"
              }`}
            >
              How it works
            </Link>
          </div>
        </aside>
      )}

      {/* Main Content */}
        <div className="min-w-0 flex-1 flex flex-col">
        {/* Top bar: show MMIS link when sidebar is hidden so users can reach the dashboard */}
        <Header showMMIS={false} brandLogo={hideSidebar} />
        <PagePath />

        {/* Page Body — flex-1 + min-h-0 so this column scrolls on short viewports (laptop); sticky bars work reliably */}
          <main className="min-h-0 flex-1 overflow-y-auto bg-transparent p-4 transition-colors">
            <PMAssignmentBanner />
            {children}
          </main>
        </div>
      </div>
      <UpdateBanner />
      <HelpAssistant />
      <CommandPalette />
    </LayoutProvider>
  );
}
