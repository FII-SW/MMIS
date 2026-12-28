/**
 * Sister tools linked from the MMIS app launcher (header waffle) and Ctrl+K.
 *
 * Where the L6 Test Dashboard address comes from, first match wins:
 *   1. Super Admin → Settings → "L6 Test Dashboard link"   (changeable any time, no redeploy)
 *   2. VITE_L6_DASHBOARD_URL in the frontend .env           (set per environment at build time)
 *   3. The built-in default below
 */

export const DEFAULT_L6_DASHBOARD_URL = "https://10.20.233.72/test-reports/";

const ENV_L6_URL = import.meta.env?.VITE_L6_DASHBOARD_URL;

const isWebAddress = (value) => typeof value === "string" && /^https?:\/\/\S+$/i.test(value.trim());

export function resolveL6Url({ serverUrl, envUrl } = {}) {
  if (isWebAddress(serverUrl)) return serverUrl.trim();
  if (isWebAddress(envUrl)) return envUrl.trim();
  return DEFAULT_L6_DASHBOARD_URL;
}

/** @typedef {{ id: string, name: string, shortName: string, description: string, href: string, badge?: string, accent: string, iconBg: string }} LinkedApp */

/** @returns {LinkedApp[]} */
export function buildLinkedApps(serverLinks = {}) {
  return [
    {
      id: "l6-test-dashboard",
      name: "L6 Test Dashboard",
      shortName: "L6",
      description: "Line 6 first-pass yield · FBT, ICT, BSI",
      href: resolveL6Url({ serverUrl: serverLinks?.l6_dashboard_url, envUrl: ENV_L6_URL }),
      badge: "Live FPY",
      accent: "from-sky-600 to-blue-700",
      iconBg: "bg-gradient-to-br from-sky-500 to-blue-700",
    },
    {
      id: "tickets",
      name: "Tickets",
      shortName: "TK",
      description: "Bugs, assignment, and KPI points",
      href: "/dashboard/tickets",
      badge: "KPI",
      accent: "from-violet-600 to-indigo-700",
      iconBg: "bg-gradient-to-br from-violet-500 to-indigo-700",
    },
  ];
}

/** Used until the server's links have loaded (and if they can't be loaded). */
export const LINKED_APPS = buildLinkedApps();

export function openLinkedApp(app) {
  if (!app?.href) return;
  window.open(app.href, "_blank", "noopener,noreferrer");
}
