import { projectRequiresTestArea } from "./inventoryRules";
import { soleTestAreaForProject } from "./testAreas";
import { fixtureListUrl, testAreaUrl } from "../components/maintenance/links";
import { directServerArea, serversListUrl, serversProjectUrl } from "./servers";

const HOME = { label: "Dashboard", to: "/dashboard" };

function current(label) {
  return { label };
}

function link(label, to) {
  return { label, to };
}

function cleanPath(pathname) {
  if (!pathname) return "/";
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

export function requestProjectStep(project) {
  if (!project || !hasTestAreaStep(project)) return "/dashboard/request";
  return `/dashboard/request/test-area?project=${encodeURIComponent(project)}`;
}

function hasTestAreaStep(project) {
  return Boolean(project) && projectRequiresTestArea(project) && !soleTestAreaForProject(project);
}

function requestSearchHref(params) {
  const query = new URLSearchParams();
  ["project", "test_area", "fixture_id", "from"].forEach((key) => {
    const value = params.get(key);
    if (value) query.set(key, value);
  });
  const text = query.toString();
  return text ? `/dashboard/request/search?${text}` : "/dashboard/request/search";
}

function restockItemsHref(project, testArea) {
  const query = new URLSearchParams();
  if (project) query.set("project", project);
  if (testArea) query.set("test_area", testArea);
  const text = query.toString();
  return text ? `/dashboard/restock/items?${text}` : "/dashboard/restock/items";
}

function locationCrumbs(sectionLabel, sectionTo, project, testArea, projectTo, areaTo) {
  const crumbs = [link(sectionLabel, sectionTo)];
  if (project) {
    crumbs.push(projectTo ? link(project, projectTo) : current(project));
  }
  if (testArea) {
    crumbs.push(areaTo ? link(testArea, areaTo) : current(testArea));
  }
  return crumbs;
}

function requestCrumbs(path, params) {
  const project = params.get("project");
  const testArea = params.get("test_area");
  const projectTo = requestProjectStep(project);

  if (path === "/dashboard/request") return [current("Request")];

  if (path === "/dashboard/request/test-area") {
    return [link("Request", "/dashboard/request"), current(project || "Test area")];
  }

  if (path === "/dashboard/request/search") {
    return locationCrumbs(
      "Request",
      "/dashboard/request",
      project,
      testArea,
      testArea && project ? projectTo : null,
      null
    );
  }

  if (path.startsWith("/dashboard/request/item/")) {
    const crumbs = locationCrumbs(
      "Request",
      "/dashboard/request",
      project,
      testArea,
      project ? projectTo : null,
      project ? requestSearchHref(params) : null
    );
    if (!testArea && project) {
      crumbs[crumbs.length - 1] = link(project, requestSearchHref(params));
    }
    crumbs.push(current("Item"));
    return crumbs;
  }

  return [current("Request")];
}

function restockCrumbs(path, params) {
  const project = params.get("project");
  const testArea = params.get("test_area");
  const projectTo = hasTestAreaStep(project)
    ? `/dashboard/restock/test-area?project=${encodeURIComponent(project)}`
    : "/dashboard/restock/project";
  const section = link("Restock", "/dashboard/restock/project");

  if (path === "/dashboard/restock" || path === "/dashboard/restock/project") {
    return [current("Restock")];
  }
  if (path === "/dashboard/restock/test-area") {
    return [section, current(project || "Test area")];
  }
  if (path === "/dashboard/restock/items") {
    return locationCrumbs(
      "Restock",
      "/dashboard/restock/project",
      project,
      testArea,
      testArea && project ? projectTo : null,
      null
    );
  }
  if (path === "/dashboard/restock/project/add-new") {
    return [section, current("Add new")];
  }
  if (path === "/dashboard/restock/project/add-new-stock") {
    return [section, link("Add new", "/dashboard/restock/project/add-new"), current("New stock")];
  }
  if (path === "/dashboard/restock/project/add-new-fixture") {
    return [section, link("Add new", "/dashboard/restock/project/add-new"), current("New fixture")];
  }
  if (/^\/dashboard\/restock\/item\/[^/]+\/edit$/.test(path)) {
    const crumbs = locationCrumbs(
      "Restock",
      "/dashboard/restock/project",
      project,
      testArea,
      project ? projectTo : null,
      project ? restockItemsHref(project, testArea) : null
    );
    if (!testArea && project) {
      crumbs[crumbs.length - 1] = link(project, restockItemsHref(project, null));
    }
    crumbs.push(current("Edit item"));
    return crumbs;
  }
  if (/^\/dashboard\/restock\/fixture\/[^/]+\/edit$/.test(path)) {
    return [section, current("Edit fixture")];
  }
  return [current("Restock")];
}

function maintenanceCrumbs(path, params) {
  const project = params.get("project");
  const testArea = params.get("test_area");
  const sectionTo = "/dashboard/maintenance";
  const projectTo = project
    ? hasTestAreaStep(project)
      ? testAreaUrl(project)
      : sectionTo
    : null;

  if (path === "/dashboard/maintenance") return [current("Fixture Maintenance")];
  if (path === "/dashboard/maintenance/dashboard") {
    const tab = params.get("tab") === "mine" ? "My PMs" : "PM Dashboard";
    return [link("Fixture Maintenance", sectionTo), current(tab)];
  }
  if (path === "/dashboard/maintenance/test-area") {
    return [link("Fixture Maintenance", sectionTo), current(project || "Test area")];
  }
  if (path === "/dashboard/maintenance/work") {
    if (params.get("all") === "1") {
      return [link("Fixture Maintenance", sectionTo), current("All fixtures")];
    }
    return locationCrumbs(
      "Fixture Maintenance",
      sectionTo,
      project,
      testArea,
      project && projectTo !== sectionTo ? projectTo : project ? sectionTo : null,
      null
    );
  }
  if (path.startsWith("/dashboard/maintenance/fixture/")) {
    const areaHref = project ? fixtureListUrl(project, testArea) : null;
    const crumbs = locationCrumbs(
      "Fixture Maintenance",
      sectionTo,
      project,
      testArea,
      project && projectTo !== sectionTo ? projectTo : project ? sectionTo : null,
      areaHref
    );
    if (!testArea && project) {
      crumbs[crumbs.length - 1] = link(project, areaHref || sectionTo);
    }
    crumbs.push(current("Fixture"));
    return crumbs;
  }
  return [current("Fixture Maintenance")];
}

function serverCrumbs(path, params) {
  const project = params.get("project");
  const testArea = params.get("test_area");
  const sectionTo = "/dashboard/servers";
  const projectTo = project ? serversProjectUrl(project) : null;

  if (path === "/dashboard/servers") return [current("Servers")];
  if (path === "/dashboard/servers/inventory") {
    const crumbs = locationCrumbs(
      "Servers",
      sectionTo,
      project,
      testArea,
      project ? projectTo : null,
      project && testArea ? serversListUrl(project, testArea) : null
    );
    crumbs.push(current("Inventory"));
    return crumbs;
  }
  if (path === "/dashboard/servers/test-area") {
    return [link("Servers", sectionTo), current(project || "Test area")];
  }
  if (path === "/dashboard/servers/list") {
    return locationCrumbs(
      "Servers",
      sectionTo,
      project,
      directServerArea(project) && testArea === directServerArea(project) ? null : testArea,
      project && projectTo !== sectionTo ? projectTo : project ? sectionTo : null,
      null
    );
  }
  return [current("Servers")];
}

const REPORTS = {
  "/dashboard/reports/current-inventory": "Current Inventory",
  "/dashboard/reports/customized": "Customized Report",
  "/dashboard/reports/low-stock": "Low Stock Report",
  "/dashboard/reports/spending": "Spending Report",
  "/dashboard/reports/preventive-maintenance": "Preventive Maintenance",
};

const SIMPLE = {
  "/dashboard/alerts": "Low Stock",
  "/dashboard/activity": "Activity History",
  "/dashboard/tickets": "Tickets",
  "/dashboard/documents": "Documents",
  "/dashboard/how-it-works": "How it works",
  "/dashboard/fixtures": "Fixtures",
  "/dashboard/transfer": "Transfer",
  "/dashboard/profile": "My Profile",
  "/dashboard/change-password": "Change Password",
  "/dashboard/return": "Return",
};

/**
 * Clickable path for the current page. The last crumb is the page you are on.
 * Earlier crumbs link to that step so you can jump back.
 */
export function buildPagePath(pathname, search = "") {
  const path = cleanPath(pathname);
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const home = path === "/dashboard" ? [current("Dashboard")] : [HOME];

  if (path === "/dashboard") return home;

  let rest = [];
  if (path.startsWith("/dashboard/request")) rest = requestCrumbs(path, params);
  else if (path.startsWith("/dashboard/restock")) rest = restockCrumbs(path, params);
  else if (path.startsWith("/dashboard/maintenance")) rest = maintenanceCrumbs(path, params);
  else if (path.startsWith("/dashboard/servers")) rest = serverCrumbs(path, params);
  else if (path === "/dashboard/reports") rest = [current("Reports")];
  else if (REPORTS[path] || path === "/dashboard/stock") {
    rest = [link("Reports", "/dashboard/reports"), current(REPORTS[path] || "Current Inventory")];
  } else if (path === "/dashboard/stock/families") {
    rest = [
      link("Reports", "/dashboard/reports"),
      link("Current Inventory", "/dashboard/reports/current-inventory"),
      current("Item families"),
    ];
  } else if (path === "/dashboard/calibration") rest = [current("Calibration")];
  else if (path.startsWith("/dashboard/calibration/")) {
    rest = [link("Calibration", "/dashboard/calibration"), current("Asset")];
  } else if (path === "/dashboard/super-admin") {
    const tab = params.get("tab");
    const labels = {
      users: "Users",
      assignments: "PM Assignments",
      cadence: "PM Cadence",
      workload: "Workload",
      announcements: "Announcements",
      checklists: "Checklists",
      audit: "Audit Log",
      settings: "Settings",
    };
    rest = tab && labels[tab]
      ? [link("Super Admin", "/dashboard/super-admin"), current(labels[tab])]
      : [current("Super Admin")];
  } else if (path.startsWith("/dashboard/return/item/")) {
    rest = [link("Return", "/dashboard/return"), current("Item")];
  } else if (SIMPLE[path]) rest = [current(SIMPLE[path])];
  else {
    const segment = path.split("/").filter(Boolean).pop() || "Page";
    rest = [current(segment.replace(/-/g, " ").replace(/\b\w/g, (char) => char.toUpperCase()))];
  }

  return [...home, ...rest];
}
