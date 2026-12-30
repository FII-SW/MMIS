import { LIFECYCLE_OPTIONS, lifecycleLabel } from "./fixtureLifecycle";

/** Server inventory areas. Keysight records Keysight ID, PC IP, and the two MAC addresses. */
export const SERVER_TEST_AREAS = [
  "FBT_Mobo",
  "FBT_Agora",
  "Keysight",
  "IC_Programming",
  "Flying_Probe",
];

export function isKeysightServerArea(area) {
  return area === "Keysight";
}

export function isKeysightServerProject(project) {
  return String(project || "").trim() === "Keysight";
}

export function isIcProgrammingServerProject(project) {
  const name = String(project || "").trim();
  return name === "IC Programming" || name === "Hi-Lo";
}

export function isFlyingProbeServerProject(project) {
  return String(project || "").trim() === "Flying Probe";
}

/** Projects that open one server list and do not use FBT Mobo or FBT Agora. */
export function directServerArea(project) {
  if (isKeysightServerProject(project)) return "Keysight";
  if (isIcProgrammingServerProject(project)) return "IC_Programming";
  if (isFlyingProbeServerProject(project)) return "Flying_Probe";
  return null;
}

export function serverProjectName(project) {
  return isIcProgrammingServerProject(project) ? "IC Programming" : String(project || "").trim();
}

/** Areas shown after picking a project. */
export function serverAreasForProject(project) {
  const direct = directServerArea(project);
  if (direct) return [direct];
  return ["FBT_Mobo", "FBT_Agora"];
}

export const SERVER_AREA_LABELS = {
  FBT_Mobo: "FBT Mobo",
  FBT_Agora: "FBT Agora",
  Keysight: "Keysight",
  IC_Programming: "IC Programming",
  Flying_Probe: "Flying Probe",
};

export const SERVER_STATUS_OPTIONS = LIFECYCLE_OPTIONS;

export function serverAreaLabel(area) {
  return SERVER_AREA_LABELS[area] || area;
}

export function serverStatusLabel(status) {
  return lifecycleLabel(status);
}

export const SERVERS_TITLE = "Servers";
export const SERVERS_BASE = "/dashboard/servers";
export const SERVERS_INVENTORY_URL = `${SERVERS_BASE}/inventory`;

export function serversTestAreaUrl(project) {
  return `${SERVERS_BASE}/test-area?project=${encodeURIComponent(project)}`;
}

/** Keysight, IC Programming, and Flying Probe open their server list directly. */
export function serversProjectUrl(project) {
  const direct = directServerArea(project);
  if (direct) return serversListUrl(serverProjectName(project), direct);
  return serversTestAreaUrl(project);
}

export function serversListUrl(project, testArea) {
  const q = new URLSearchParams();
  if (project) q.set("project", project);
  if (testArea) q.set("test_area", testArea);
  return `${SERVERS_BASE}/list?${q.toString()}`;
}

export function serversInventoryUrl({ project, testArea } = {}) {
  const q = new URLSearchParams();
  if (project) q.set("project", project);
  if (testArea) q.set("test_area", testArea);
  const qs = q.toString();
  return qs ? `${SERVERS_INVENTORY_URL}?${qs}` : SERVERS_INVENTORY_URL;
}

export const SERVER_CSV_HEADERS = [
  "Project",
  "Test Area",
  "Server Model",
  "Serial Number",
  "MAC Address",
  "OS Type",
  "OS Version",
  "Line",
  "CPU",
  "Memory",
  "Storage",
  "Status",
  "Server IP",
  "ZPE Switch",
  "Network Switch",
  "Arista Switch",
  "UPS",
  "Notes",
];

function csvCell(value) {
  const text = String(value ?? "");
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function localDateStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Download server rows as UTF-8 CSV (Excel-friendly BOM). */
const KEYSIGHT_CSV_HEADERS = [
  "Project",
  "Test Area",
  "Keysight ID",
  "PC IP Address",
  "Testhead MAC Address",
  "PC MAC Address",
  "Notes",
];

export function downloadServersCsv(servers, { project, testArea } = {}) {
  const keysightOnly =
    isKeysightServerArea(testArea) ||
    ((servers || []).length > 0 && (servers || []).every((s) => isKeysightServerArea(s.test_area)));
  const headers = keysightOnly ? KEYSIGHT_CSV_HEADERS : SERVER_CSV_HEADERS;
  const rows = (servers || []).map((s) =>
    keysightOnly
      ? [
          s.project_name,
          s.test_area,
          s.server_model,
          s.server_ip,
          s.testhead_mac_address,
          s.mac_address,
          s.notes,
        ]
      : [
          s.project_name,
          s.test_area,
          s.server_model,
          s.serial_number,
          s.mac_address,
          s.os_type,
          s.os_version,
          s.line,
          s.cpu,
          s.memory,
          s.storage,
          serverStatusLabel(s.status),
          s.server_ip,
          s.zpe_switch,
          s.network_switch,
          s.arista_switch,
          s.ups,
          s.notes,
        ]
  );
  const csv = [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  const parts = ["server_inventory"];
  if (project) parts.push(String(project).replace(/\s+/g, "_"));
  if (testArea) parts.push(String(testArea));
  parts.push(localDateStamp());
  const filename = `${parts.join("_")}.csv`;
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const EMPTY_SERVER_FORM = {
  server_model: "",
  serial_number: "",
  mac_address: "",
  testhead_mac_address: "",
  os_type: "",
  os_version: "",
  line: "",
  cpu: "",
  memory: "",
  storage: "",
  status: "production",
  server_ip: "",
  zpe_switch: "",
  network_switch: "",
  arista_switch: "",
  ups: "",
  notes: "",
};

/** Form sections for add/edit panel. */
export const SERVER_FORM_SECTIONS = [
  {
    id: "identity",
    title: "Server",
    fields: [
      { key: "server_model", label: "Model", required: true, placeholder: "Model" },
      { key: "serial_number", label: "Serial", placeholder: "Serial" },
      { key: "line", label: "Line", placeholder: "Line" },
      {
        key: "status",
        label: "Status",
        type: "select",
        required: true,
        options: SERVER_STATUS_OPTIONS,
      },
    ],
  },
  {
    id: "hardware",
    title: "Hardware",
    fields: [
      { key: "cpu", label: "CPU", placeholder: "e.g. 16 cores" },
      { key: "memory", label: "Memory", placeholder: "e.g. 64 GB" },
      { key: "storage", label: "Storage", placeholder: "e.g. 2 TB SSD" },
    ],
  },
  {
    id: "network",
    title: "Network",
    fields: [
      { key: "server_ip", label: "IP", placeholder: "IP" },
      { key: "mac_address", label: "MAC", placeholder: "MAC" },
      { key: "zpe_switch", label: "ZPE", placeholder: "ZPE" },
      { key: "network_switch", label: "Network switch", placeholder: "Network switch" },
      { key: "arista_switch", label: "Arista", placeholder: "Arista" },
    ],
  },
  {
    id: "os",
    title: "OS",
    fields: [
      { key: "os_type", label: "OS type", placeholder: "OS type" },
      { key: "os_version", label: "OS version", placeholder: "OS version" },
    ],
  },
  {
    id: "power",
    title: "Power",
    fields: [{ key: "ups", label: "UPS", placeholder: "UPS" }],
  },
];

export const KEYSIGHT_FORM_SECTIONS = [
  {
    id: "keysight",
    title: "Keysight",
    fields: [
      { key: "server_model", label: "Keysight ID", required: true, placeholder: "Keysight ID" },
      { key: "server_ip", label: "PC IP address", placeholder: "PC IP address" },
      { key: "testhead_mac_address", label: "Testhead MAC address", placeholder: "Testhead MAC address" },
      { key: "mac_address", label: "PC MAC address", placeholder: "PC MAC address" },
    ],
  },
];

export function serverFormSections(testArea) {
  return isKeysightServerArea(testArea) ? KEYSIGHT_FORM_SECTIONS : SERVER_FORM_SECTIONS;
}

export function serverSearchBlob(server) {
  return [
    server.server_model,
    server.serial_number,
    server.mac_address,
    server.testhead_mac_address,
    server.os_type,
    server.os_version,
    server.line,
    server.cpu,
    server.memory,
    server.storage,
    serverStatusLabel(server.status),
    server.status,
    server.server_ip,
    server.zpe_switch,
    server.network_switch,
    server.arista_switch,
    server.ups,
    server.notes,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

export function serverMissingFields(server) {
  if (isKeysightServerArea(server.test_area)) {
    const missing = [];
    if (!server.server_ip) missing.push("PC IP address");
    if (!server.testhead_mac_address) missing.push("Testhead MAC address");
    if (!server.mac_address) missing.push("PC MAC address");
    return missing;
  }
  const missing = [];
  if (!server.serial_number) missing.push("Serial");
  if (!server.mac_address) missing.push("MAC");
  if (!server.os_type) missing.push("OS type");
  if (!server.os_version) missing.push("OS version");
  if (!server.line) missing.push("Line");
  if (!server.cpu) missing.push("CPU");
  if (!server.memory) missing.push("Memory");
  if (!server.storage) missing.push("Storage");
  if (!server.server_ip) missing.push("IP");
  if (!server.zpe_switch) missing.push("ZPE");
  if (!server.network_switch) missing.push("Network");
  if (!server.arista_switch) missing.push("Arista");
  if (!server.ups) missing.push("UPS");
  return missing;
}
