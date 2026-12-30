/**
 * MMIS help knowledge base — workflows, projects, and step-by-step guides.
 */
import { getProjects, DEFAULT_PROJECTS } from "../utils/projects";
import { DEFAULT_TEST_AREAS } from "../utils/testAreas";
import { textMatchesSearch } from "../utils/searchText";

/** Projects that skip test area selection in Request and Restock. */
export const SKIP_TEST_AREA_PROJECTS = ["IC Programming", "Hi-Lo", "Flying Probe", "Development"];
/** Shown in help (omit legacy Hi-Lo label). */
const SKIP_TEST_AREA_HELP = ["IC Programming", "Flying Probe", "Development"];

/** @typedef {{ label: string, path: string }} HelpLink */
/** @typedef {{ heading?: string, steps: string[] }} HelpSection */
/** @typedef {{ id: string, label: string, description: string, steps: string[], links?: HelpLink[] }} HelpBranch */

/**
 * @typedef {Object} HelpArticle
 * @property {string} id
 * @property {string} title
 * @property {string} summary
 * @property {string[]} [steps]
 * @property {HelpSection[]} [sections]
 * @property {HelpBranch[]} [branches]
 * @property {HelpLink[]} [links]
 * @property {string[]} [roles]
 * @property {string[]} [routes]
 * @property {string[]} [keywords]
 * @property {string} [icon]
 * @property {string} [category]
 * @property {boolean} [showProjects]
 * @property {boolean} [showTestAreas]
 */

/** Main workflow cards shown on the help home screen. */
export const WORKFLOW_CARDS = [
  {
    id: "request",
    title: "Request Item",
    icon: "📤",
    description: "Check out inventory for your project and test area.",
    color: "blue",
    roles: ["admin", "user"],
    articleId: "request-flow",
  },
  {
    id: "return",
    title: "Return Item",
    icon: "📥",
    description: "Bring checked-out items back to inventory.",
    color: "green",
    roles: ["admin", "user"],
    articleId: "return-flow",
  },
  {
    id: "maintenance",
    title: "Fixture Maintenance",
    icon: "🛠️",
    description: "Record fixture PMs, handle failed tasks, and check what is due.",
    color: "teal",
    roles: ["admin", "user", "viewer"],
    articleId: "maintenance-hub",
  },
  {
    id: "restock",
    title: "Restock Inventory",
    icon: "📦",
    description: "Update existing stock or add new items (admin).",
    color: "amber",
    roles: ["admin"],
    articleId: "restock-hub",
  },
  {
    id: "transfer",
    title: "Transfer Inventory",
    icon: "🔄",
    description: "Move stock between projects or test areas (admin).",
    color: "purple",
    roles: ["admin"],
    articleId: "transfer-flow",
  },
  {
    id: "tickets",
    title: "Tickets",
    icon: "🎫",
    description: "Report a bug or task, assign it, and close it when the fix is accepted.",
    color: "blue",
    roles: ["admin", "user", "viewer"],
    articleId: "tickets-flow",
  },
];

/** @type {HelpArticle[]} */
export const HELP_ARTICLES = [
  {
    id: "getting-started",
    title: "Getting started with MMIS",
    icon: "🏠",
    category: "General",
    summary: "Overview of the Material Management Inventory System.",
    steps: [
      "Sign in with your employee username and password.",
      "New people can Create an account on the sign-in page. Self-signup always starts as Viewer. A Super Admin changes the access level under Super Admin → Users.",
      "Use the left sidebar for Request, Return, Reports, Alerts, Documents, Fixture Maintenance, and more. How it works, at the bottom of the sidebar, shows the steps for each of these.",
      "Tickets is a sister tool. Open it from the apps button in the header. Use it for bugs and tasks, not for stock checkout.",
      "Use the blue Back button at the top-left to go to the previous step.",
      "Admins also see Restock and Transfer in the sidebar.",
    ],
    showProjects: true,
    links: [{ label: "Open Dashboard", path: "/dashboard" }],
    keywords: ["start", "overview", "navigation", "menu", "mmis"],
    routes: ["/dashboard"],
  },
  {
    id: "request-flow",
    title: "How to request an item",
    icon: "📤",
    category: "Workflows",
    summary: "Check out inventory for a project and test area.",
    roles: ["admin", "user"],
    showProjects: true,
    showTestAreas: true,
    sections: [
      {
        heading: "Step 1 — Open Request",
        steps: ["Click Request in the left sidebar."],
      },
      {
        heading: "Step 2 — Select your project",
        steps: [
          "Choose your project from the list (see all MMIS projects below).",
          `Projects that skip test area: ${SKIP_TEST_AREA_HELP.join(", ")} — these go straight to item search.`,
          "IC Programming is the shared programmer cell (not a customer project). It was formerly labeled Hi-Lo.",
          "All other projects require a test area in the next step.",
        ],
      },
      {
        heading: "Step 3 — Select test area (if required)",
        steps: [
          "Pick the test area where the material will be used (for example FBT_Agora, ICT_Mobo, TOOLS).",
          "Skip this step automatically for IC Programming, Flying Probe, and Development.",
        ],
      },
      {
        heading: "Step 4 — Find and request the item",
        steps: [
          "Search by item name, part number, or description.",
          "Click the item to open details.",
          "Select the fixture the item is for. For IC Programming, pick the machine (AT3-310A2, AT3-310A2N, …).",
          "TOOLS and Golden_Board items list every fixture of the project (the tag shows its test area).",
          "FBT, BSI, and ICT stock is listed under both Mobo and Agora. A shared cable restocked in one area can be requested from the other. The row shows where the stock actually lives.",
          "Enter quantity and submit the request.",
          "Your checkout appears under Return when you need to bring items back.",
        ],
      },
    ],
    links: [
      { label: "Start Request", path: "/dashboard/request" },
      { label: "View Returns", path: "/dashboard/return" },
    ],
    keywords: ["request", "checkout", "borrow", "take", "item", "project", "test area"],
    routes: ["/dashboard/request"],
  },
  {
    id: "return-flow",
    title: "How to return an item",
    icon: "📥",
    category: "Workflows",
    summary: "Return checked-out items to inventory.",
    roles: ["admin", "user"],
    sections: [
      {
        heading: "When to return",
        steps: [
          "Return items when you no longer need them or when a job is complete.",
          "Returns apply to your own active checkouts only.",
        ],
      },
      {
        heading: "Return steps",
        steps: [
          "Open Return from the sidebar.",
          "Find your active checkout in the list.",
          "Click the item to open the return form.",
          "Enter the quantity you are returning and confirm.",
          "Partial returns are supported — return the rest later if needed.",
        ],
      },
    ],
    links: [
      { label: "Open Returns", path: "/dashboard/return" },
      { label: "Start New Request", path: "/dashboard/request" },
    ],
    keywords: ["return", "bring back", "checkout", "active", "transaction"],
    routes: ["/dashboard/return"],
  },
  {
    id: "maintenance-hub",
    title: "How to use Fixture Maintenance",
    icon: "🛠️",
    category: "Fixture Maintenance",
    summary: "Record preventive maintenance (PM) on fixtures. Pick what you need to do.",
    branches: [
      {
        id: "pm-record",
        label: "Record a PM (most common)",
        description: "Project → test area → fixture → fill the checklist → submit.",
        steps: [
          "Click Fixture Maintenance in the left sidebar, then Fixtures.",
          "Select Project Name, for example Bondi Beach.",
          "Select Test Area, for example FBT_Mobo. Projects without test areas skip this step.",
          "Select Fixture: the list shows the most urgent first. Search by fixture name, asset tag, serial, line, or manufacturer, or tap a status button (Overdue, Due soon, Paused…) to filter.",
          "Admins can click Edit asset, serial, line to change those fields for the fixtures on the list. Asset tag and serial are typed per fixture. The same line or manufacturer can be applied to several selected fixtures.",
          "Click Open on the fixture (or click its Biweekly / Monthly status to go straight to that checklist).",
          "Click Record Biweekly PM or Record Monthly PM. Weekly PM can still be recorded and does not count as overdue.",
          "To change the tasks, click Edit checklist, update the list, then Save checklist. That saved list is used on every fixture in the same project and test area, for example every Bondi Beach FBT_Mobo fixture. You can edit the list again later.",
          "Customized PM is a separate tab for everyday or extra checks. Save that list once for the project and test area, then record it on any matching fixture. Customized PM does not change the monthly, biweekly, or weekly due date.",
          "FBT and BSI PMs start with Maintenance details (all required): choose Preventive or Corrective, enter the Activation counter, enter the Downtime while performing maintenance in minutes (0 if none), and say whether any commodity was replaced. If yes, describe its condition and location.",
          "Mark every task Passed, Failed, or N/A. Use Mark all passed when everything is OK, then change any that failed.",
          "If a task failed, write what you found or fixed in Notes (required).",
          "Add spare parts if you used any (see “Use spare parts during a PM”).",
          "Complete Board validation: serial number, GPN number, Pass or Fail, and upload a screenshot of the board test record. Fail still saves the PM; do not release to production until it Passes.",
          "Click the green Submit button. The fixture status turns green (Up to date) and the PM appears under PM History.",
          "Tip: your progress is saved while you work. If you leave the page, it is restored next time.",
        ],
        links: [{ label: "Fixtures", path: "/dashboard/maintenance" }],
      },
      {
        id: "pm-due",
        label: "Find which PMs are due",
        description: "See overdue and due-soon PMs for all fixtures.",
        steps: [
          "The red button at the top of every page shows how many fixtures have a late PM. Click it to open the To do list. If more than one project is late, pick the project. From a project's fixture list, the button opens that project.",
          "Or open Fixture Maintenance → PM Dashboard → To do tab.",
          "Filter by project, test area, PM type, or search. The test area list only shows areas in the project you picked. Switch between List and Calendar view.",
          "Click a row to open that fixture’s checklist and record the PM.",
          "Under Fixtures, the project and test area cards also show counts like “3 overdue · 2 due soon”. A red border means that card has overdue PMs, and Open overdue shows only those fixtures.",
        ],
        links: [
          { label: "Open To do list", path: "/dashboard/maintenance/dashboard?tab=todo" },
          { label: "Fixtures", path: "/dashboard/maintenance" },
        ],
      },
      {
        id: "pm-failed",
        label: "A task failed / mark an issue fixed",
        description: "Failed tasks create open issues until they are repaired.",
        steps: [
          "When you submit a PM with a Failed task, MMIS opens an issue. The original PM stays Failed in history.",
          "Super Admins and the person assigned to the fixture get a bell notification. The person who just recorded it does not get a second notice.",
          "Open issues show on PM Dashboard → Issues. The fixture list says “failed” while an issue is still open.",
          "After the repair, click Mark fixed and write what was done (e.g. Replaced the part). The issue is tracked as Fixed, with who did it and when.",
          "Super Admins, the assigned user, and the person who recorded the failure are notified. The fixture list then says “fixed” instead of “failed”.",
          "A later PM that passes the same task also closes the issue and sends the same notification. That new PM is the one that passes.",
          "Need a part for the repair? Click Request spare part on the fixture page.",
        ],
        links: [{ label: "Open Issues", path: "/dashboard/maintenance/dashboard?tab=issues" }],
      },
      {
        id: "pm-parts",
        label: "Use spare parts during a PM",
        description: "Take parts from MMIS stock while recording the PM.",
        steps: [
          "In the PM checklist, scroll to 📦 Parts taken from stock.",
          "Search the item name or part number (items from this project and test area are listed).",
          "Add it and set the quantity used. Repeat for more parts.",
          "When you submit, the quantity is taken out of inventory and linked to this PM and fixture.",
          "Parts that are not in MMIS inventory: type them in the Parts replaced box instead (on FBT and BSI PMs, describe them in the commodity replaced question).",
          "Or use Request spare part on the fixture page to request an item separately.",
        ],
        links: [{ label: "Fixtures", path: "/dashboard/maintenance" }],
      },
      {
        id: "pm-mistake",
        label: "Fix a PM recorded by mistake",
        description: "Edit notes, void, or delete a PM record.",
        steps: [
          "Open the fixture → PM History tab → click the record.",
          "Edit notes: fix notes or parts text. Allowed for the person who recorded it, and admins.",
          "Void (admin): enter a reason, e.g. “Recorded on the wrong fixture”. The record stays visible but no longer counts toward PM status.",
          "Delete (admin): removes the record permanently. Use Void if you want to keep a trace.",
          "Change log shows every edit and who made it. Print gives a paper copy of the PM.",
        ],
      },
      {
        id: "pm-pause",
        label: "Fixture out of service (pause PM)",
        description: "Stop PM reminders while a fixture is broken or away (admin).",
        steps: [
          "Open the fixture page and click ⏸ Pause PM (fixture out of service).",
          "Enter a reason (required), e.g. Sent for repair, then click Pause PM.",
          "Paused fixtures show grey “PM paused” and are not counted as overdue. Tap the Paused filter on the fixture list to see them.",
          "When the fixture is back, click ▶ Resume PM. On the fixture list, tap Paused, then Resume selected or Resume all paused. The next PM is due by the end of that work week (Monthly: by the end of that month).",
          "Fixture Status (Details or bulk Edit fixture info): Production, On Hold, or Development. On Hold also needs Warehouse / PM / N/A. On Hold and Development are not shown as PM overdue.",
          "Not an admin? Ask your MMIS admin to pause or resume the fixture.",
        ],
      },
      {
        id: "pm-dashboard",
        label: "See the PM Dashboard",
        description: "Overview for leads: status, activity, and top users.",
        steps: [
          "Open Fixture Maintenance → PM Dashboard in the sidebar.",
          "Filter by search, project, test area, PM type, and From → To date & time.",
          "PM activity shows what happened in the selected dates: PMs completed, passed, failed tasks, issues found, and users who completed PMs.",
          "Click a row in “By project & test area” to open those fixtures.",
          "Use the To do tab for overdue and due-soon PMs.",
          "Use the Completed tab to list past PMs, or turn on “Only PMs I did” to see your own.",
        ],
        links: [{ label: "Open PM Dashboard", path: "/dashboard/maintenance/dashboard" }],
      },
      {
        id: "pm-mine",
        label: "My PMs (fixtures assigned to me)",
        description: "See the fixtures you are responsible for and start their PMs.",
        steps: [
          "When your Super Admin assigns fixtures to you, you get a 🔔 bell notification and a blue banner. You may also get an email.",
          "Click View my PMs, or open Fixture Maintenance → My PMs in the sidebar.",
          "The tiles at the top count your Overdue, Due soon, Never done, Up to date and Paused fixtures. Click one to show only those.",
          "Fixtures are grouped by project and test area, most urgent first. New ones (last 7 days) have a New tag.",
          "Click Start … PM → to open the fixture on the PM that is most urgent, or click a PM badge to open that PM type.",
          "The red number on the My PMs tab is how many of your fixtures are overdue or due soon.",
          "Every Monday morning you get a 🔔 reminder listing the fixtures that are overdue, due this week or never done. If a fixture stays overdue for a few days, admins are alerted as well.",
        ],
        links: [{ label: "Open My PMs", path: "/dashboard/maintenance/dashboard?tab=mine" }],
      },
    ],
    keywords: [
      "maintenance", "pm", "preventive", "fixture", "checklist", "weekly", "biweekly", "monthly", "quarterly",
      "record", "overdue", "due", "failed", "issue", "pause", "void", "delete", "dashboard", "to do", "spare",
      "my pms", "assigned", "assignment", "responsible", "notification",
    ],
    routes: ["/dashboard/maintenance"],
  },
  {
    id: "maintenance-status",
    title: "PM status colours & schedule",
    icon: "🚦",
    category: "Fixture Maintenance",
    summary: "What Overdue, Due soon, Never done, Up to date, and Paused mean, and how often each PM is due.",
    sections: [
      {
        heading: "Status colours",
        steps: [
          "🔴 Overdue: a work week (or month) ended without the PM, or the last PM for that type Failed. It stays overdue until a later PM passes. Do it first.",
          "🟡 Due soon: due within the next 7 days (Monthly) or by the end of this work week (Biweekly).",
          "⚪ Never done: no PM recorded yet and the first one is not due yet.",
          "🟢 Up to date: already done for this period; next due is about one month (or one week) from that date.",
          "⚫ PM paused: fixture manually paused; not counted as overdue.",
          "🟠 On Hold / 🟣 Development: fixture status; not counted as overdue (set under Details or bulk edit).",
          "The date a fixture was added to MMIS does not matter: every fixture follows the same work weeks.",
          "Fixture maintenance starts fresh on 1 January 2027. Weekly, biweekly, and monthly status ignore PM records from before that date. Those older records stay in PM History.",
          "The first PM after that start gets a full interval: weekly is due 8 January, biweekly is due 15 January, and monthly is due 1 February. Biweekly becomes overdue on 16 January if it is still not done.",
        ],
      },
      {
        heading: "Which PMs apply",
        steps: [
          "FBT test areas (FBT_Mobo, FBT_Agora): Biweekly PM within 2 work weeks (done in WW38 → due by the end of WW40). Weekly PM can still be recorded and does not count as overdue.",
          "BSI test areas (BSI_Mobo): Biweekly and Monthly PM are required. The checklist is the same; only how often it is due changes. Weekly PM can still be recorded and does not count as overdue.",
          "A Monthly PM also counts for Biweekly — no need to do both on the same day. A Weekly PM does not replace Biweekly or Monthly.",
          "Monthly PM is due one calendar month after the last completed date (done on the 5th → next due on the 5th next month). Completing early does not push the next due almost two months out.",
          "ICT_Mobo / ICT_Agora (board projects): Monthly GL6 ICT Fixtures PM. Not used on IC Programming, Keysight, or Flying Probe.",
          "Keysight / 3070: Monthly Keysight i3070 System PM (DOC-001523) and Calibration (6-month cycle).",
          "Other test areas have no PM checklist yet. Quarterly PM will appear once its checklist is set up.",
        ],
      },
    ],
    links: [{ label: "Fixtures", path: "/dashboard/maintenance" }],
    keywords: ["status", "colour", "color", "overdue", "due soon", "never done", "paused", "interval", "schedule", "how often"],
    routes: ["/dashboard/maintenance"],
  },
  {
    id: "restock-hub",
    title: "How to restock inventory",
    icon: "📦",
    category: "Workflows",
    summary: "Choose whether you are updating existing stock or creating a new item.",
    showProjects: true,
    showTestAreas: true,
    roles: ["admin"],
    branches: [
      {
        id: "restock-existing",
        label: "Item already exists",
        description: "Update quantity or details for an item already in inventory.",
        steps: [
          "Open Restock from the sidebar.",
          "Select the project, then the test area (unless the project skips test area).",
          "Search for the existing item in the list.",
          "Click the item to open the edit form.",
          "Update quantity, minimum stock, location, or other fields.",
          "Save — changes appear immediately in Request search and Reports.",
        ],
        links: [{ label: "Start Restock", path: "/dashboard/restock" }],
      },
      {
        id: "restock-new-inventory",
        label: "Create new inventory item",
        description: "Add a brand-new part or consumable that is not in the system yet.",
        steps: [
          "Open Restock → select project → select test area (if required).",
          "On the item list page, choose Add New (or go to the add-new option).",
          "Select New Inventory.",
          "Fill in item name, part number, quantity, minimum stock, and optional image.",
          "Save — the new item is available for Request and Reports.",
        ],
        links: [
          { label: "Start Restock", path: "/dashboard/restock" },
          { label: "Add New Stock", path: "/dashboard/restock/project/add-new" },
        ],
      },
      {
        id: "restock-new-fixture",
        label: "Create new fixture",
        description: "Add a new fixture record for tooling or equipment.",
        steps: [
          "Open Restock → select project → select test area (if required).",
          "On the item list page, choose Add New.",
          "Select New Fixtures.",
          "Enter fixture details (name, ID, location, quantity, etc.).",
          "Save — the fixture appears in inventory for that project and test area.",
        ],
        links: [
          { label: "Start Restock", path: "/dashboard/restock" },
          { label: "Add New Fixture", path: "/dashboard/restock/project/add-new-fixture" },
        ],
      },
    ],
    keywords: ["restock", "add stock", "quantity", "fixture", "admin", "existing", "new item", "create"],
    routes: ["/dashboard/restock"],
  },
  {
    id: "test-area-selection",
    title: "Test areas explained",
    icon: "📍",
    category: "Reference",
    summary: "Why test areas matter and which projects skip them.",
    showProjects: true,
    showTestAreas: true,
    sections: [
      {
        heading: "Purpose",
        steps: [
          "Test areas track where materials are used on the production floor.",
          "Inventory counts and requests are tied to project + test area.",
        ],
      },
      {
        heading: "Projects without test area",
        steps: [
          `${SKIP_TEST_AREA_PROJECTS.join(", ")} go directly to item search.`,
          "All other projects require a test area selection.",
        ],
      },
    ],
    links: [{ label: "Request — Select Project", path: "/dashboard/request" }],
    keywords: ["test area", "fbt", "agora", "ict", "missing", "filter"],
    routes: ["/dashboard/request/test-area", "/dashboard/restock/test-area"],
  },
  {
    id: "projects-reference",
    title: "All MMIS projects",
    icon: "🗂️",
    category: "Reference",
    summary: "Complete list of projects available in Request and Restock.",
    showProjects: true,
    sections: [
      {
        heading: "Project list",
        steps: [
          "Select any project when requesting or restocking inventory.",
          "Custom projects added by admins also appear in the list.",
        ],
      },
      {
        heading: "No test area required",
        steps: [
          `${SKIP_TEST_AREA_HELP.join(", ")}.`,
          "IC Programming is a shared cell used across customer projects; request against a machine, not a board project.",
        ],
      },
    ],
    keywords: ["project", "astoria", "athena", "turin", "asahi", "keysight", "ic programming", "hi-lo", "list"],
  },
  {
    id: "servers-inventory",
    title: "Servers",
    icon: "🖥️",
    category: "Workflows",
    summary: "Record servers by project. FBT uses model, serial, IP, and switches. Keysight uses Keysight ID, PC IP, and MAC addresses.",
    roles: ["admin", "user", "viewer"],
    sections: [
      {
        heading: "Where to find it",
        steps: [
          "Open Servers in the left sidebar (separate from Fixture Maintenance and stock Inventory).",
          "Pick a project. Board projects then ask for FBT_Mobo or FBT_Agora. Keysight, IC Programming, and Flying Probe open their own server list.",
        ],
      },
      {
        heading: "What to record",
        steps: [
          "FBT_Mobo and FBT_Agora: server model, serial number, line, IP, MAC, OS, switches, and UPS.",
          "Keysight: Keysight ID, PC IP address, testhead MAC address, and PC MAC address.",
          "Optional notes (rack, cables, etc.).",
        ],
      },
      {
        heading: "Who can edit",
        steps: [
          "Everyone can view. Admins can add, edit, and delete servers.",
        ],
      },
      {
        heading: "Download CSV",
        steps: [
          "Servers → Browse & download CSV, or open a project list and click Download CSV.",
          "Filter by project and/or test area, then download the filtered rows for Excel. Keysight rows are under the Keysight project.",
        ],
      },
    ],
    links: [
      { label: "Open Servers", path: "/dashboard/servers" },
      { label: "Browse & download CSV", path: "/dashboard/servers/inventory" },
    ],
    keywords: ["server", "fbt", "ip", "mac", "os", "line", "zpe", "arista", "ups", "switch", "serial", "csv", "export"],
    routes: ["/dashboard/servers"],
  },
  {
    id: "keysight-3070",
    title: "Keysight / 3070",
    icon: "🧪",
    category: "Workflows",
    summary: "Keysight project with test area 3070 for stock, Monthly PM, and Calibration.",
    roles: ["admin", "user"],
    sections: [
      {
        heading: "Request / Return",
        steps: [
          "Request → Keysight → 3070 → pick item and fixture → submit.",
          "Return lists your Keysight checkouts the same as any other project.",
        ],
      },
      {
        heading: "Restock",
        steps: [
          "Restock → Keysight → 3070 to add or edit stock.",
          "New Fixture under Keysight with test area 3070 (name like Keysight_3070_01).",
        ],
      },
      {
        heading: "Fixture Maintenance",
        steps: [
          "Fixture Maintenance → Keysight → 3070 → open Keysight_3070_01 … _70.",
          "The fixture list shows Calibration status next to Monthly PM. Click it to open that system's calibration record.",
          "Open Monthly PM for the i3070 checklist (DOC-001523), and the Calibration tab for the 6-month calibration cycle.",
          "Keysight systems are added to Calibration automatically. Systems with no calibration yet stay on the weekly reminder until a record is saved.",
          "When a vendor certificate serial cannot be checked, confirm it belongs to this system before saving.",
          "Parts taken from stock deduct from Keysight inventory.",
        ],
      },
    ],
    links: [
      { label: "Request", path: "/dashboard/request" },
      { label: "Restock", path: "/dashboard/restock" },
      { label: "Fixture Maintenance", path: "/dashboard/maintenance" },
    ],
    keywords: ["keysight", "3070", "ict", "fixture", "pm", "doc-001523", "i3070"],
    routes: ["/dashboard/request", "/dashboard/restock", "/dashboard/maintenance"],
  },
  {
    id: "ic-programming",
    title: "IC Programming machines",
    icon: "🔌",
    category: "Workflows",
    summary: "Shared IC programmer cell — pick a machine when requesting parts.",
    roles: ["admin", "user"],
    sections: [
      {
        heading: "What it is",
        steps: [
          "IC Programming is not a customer project (Astoria, Bondi Beach, etc.). It is the shared programming cell formerly called Hi-Lo.",
          "Stock and machines live under IC Programming and are used by multiple projects.",
        ],
      },
      {
        heading: "Request workflow",
        steps: [
          "Request → IC Programming (skips test area).",
          "Open the part, then select Machine: AT3-310A2 or AT3-310A2N.",
          "Submit quantity. Activity History records which machine used the part.",
        ],
      },
      {
        heading: "Add a 3rd or 4th machine",
        steps: [
          "Restock → New Fixtures → project IC Programming.",
          "Name the machine (for example AT3-310B1). Use test area IC_Programming if prompted.",
          "It appears on the Machine list for the next request.",
        ],
      },
    ],
    links: [
      { label: "Request", path: "/dashboard/request" },
      { label: "How it works — IC Programming", path: "/dashboard/how-it-works" },
    ],
    keywords: ["ic programming", "hi-lo", "machine", "at3", "programmer", "socket"],
    routes: ["/dashboard/request"],
  },
  {
    id: "low-stock-alerts",
    title: "Low Stock",
    icon: "⚠️",
    category: "Reports & Alerts",
    summary: "Find items below minimum quantity by project and test area.",
    steps: [
      "Open Low Stock from the sidebar.",
      "Filter by project, test area, or search by item name.",
      "Predefined test areas appear even when no items are currently low.",
      "Use this page to prioritize restocking before production runs out.",
    ],
    links: [{ label: "Open Low Stock", path: "/dashboard/alerts" }],
    keywords: ["low stock", "alert", "minimum", "filter"],
    routes: ["/dashboard/alerts"],
  },
  {
    id: "reports-overview",
    title: "Reports",
    icon: "📊",
    category: "Reports & Alerts",
    summary: "Export and review inventory, spending, and custom data.",
    steps: [
      "Open Reports from the sidebar.",
      "Choose Current Inventory, Low Stock, Customized, Spending, or Preventive Maintenance report.",
      "Apply filters (project, test area, date range where available).",
      "Download or review the data on screen.",
    ],
    links: [{ label: "Open Reports", path: "/dashboard/reports" }],
    keywords: ["report", "export", "inventory", "spending"],
    routes: ["/dashboard/reports"],
  },
  {
    id: "documents-upload",
    title: "Upload documents (Admin)",
    icon: "📄",
    category: "Documents",
    summary: "Upload SOPs and project files to the document library.",
    roles: ["admin"],
    steps: [
      "Open Documents from the sidebar.",
      "Click Upload and choose a file (max 10 MB).",
      "Select scope: Project Document or Common Department Document.",
      "For project docs, pick project and optional test area, then submit.",
      "If upload fails with a session error, log out and sign in again.",
    ],
    links: [{ label: "Open Documents", path: "/dashboard/documents" }],
    keywords: ["document", "upload", "sop", "401", "token"],
    routes: ["/dashboard/documents"],
  },
  {
    id: "session-expired",
    title: "Session expired / 401 error",
    icon: "🔒",
    category: "Troubleshooting",
    summary: "Your login session timed out or needs to be refreshed.",
    steps: [
      "Sessions expire after about 8 hours.",
      "Log out, then sign in again with your username and password.",
      "Retry the action after logging back in.",
      "Contact MMIS admin if the error continues after a fresh login.",
    ],
    links: [{ label: "Go to Login", path: "/" }],
    keywords: ["401", "token", "expired", "unauthorized", "login", "session"],
  },
  {
    id: "transfer-flow",
    title: "How to transfer inventory (Admin)",
    icon: "🔄",
    category: "Workflows",
    summary: "Move stock between projects or test areas manually.",
    roles: ["admin"],
    sections: [
      {
        heading: "When to use Transfer",
        steps: [
          "Use Transfer when you need to move quantity from one project/test area to another.",
          "Both locations must already have that same part in inventory (same name, part number, and description).",
          "Automatic cross-project transfer may also happen during Request when local stock is insufficient.",
        ],
      },
      {
        heading: "Transfer steps",
        steps: [
          "Open Transfer from the sidebar (admin only).",
          "Search by item name or part number.",
          "Select the source row (the project/test area you are taking quantity from).",
          "Select the destination row (another project/test area for the same part).",
          "Enter the quantity. Fixture and remarks are optional.",
          "Click Transfer stock. Activity History records transfer out and transfer in.",
          "If the destination project does not have that item yet, add it first with Restock → Add New Stock, then transfer.",
        ],
      },
    ],
    links: [
      { label: "Open Transfer", path: "/dashboard/transfer" },
      { label: "Activity History", path: "/dashboard/activity" },
    ],
    keywords: ["transfer", "move", "between", "project", "admin", "cross"],
    routes: ["/dashboard/transfer"],
  },
  {
    id: "activity-history",
    title: "Activity History",
    icon: "📋",
    category: "Reports & Alerts",
    summary: "Audit trail of requests, returns, restocks, and transfers.",
    sections: [
      {
        heading: "What you can see",
        steps: [
          "Every request, return, restock, and related action with employee, project, and timestamp.",
          "Filter by employee, action type, project, test area, or date range.",
        ],
      },
      {
        heading: "Common uses",
        steps: [
          "Trace who checked out a part and when.",
          "Verify a restock or transfer was completed.",
          "Review team activity for a specific project or test area.",
        ],
      },
    ],
    links: [{ label: "Open Activity History", path: "/dashboard/activity" }],
    keywords: ["activity", "history", "audit", "log", "who", "trace"],
    routes: ["/dashboard/activity"],
  },
  {
    id: "tickets-flow",
    title: "Tickets",
    icon: "🎫",
    category: "Workflows",
    summary: "Open a bug or task, assign it, resolve it, and close it. Tickets is a sister tool, separate from stock.",
    roles: ["admin", "user", "viewer"],
    sections: [
      {
        heading: "Open a ticket",
        steps: [
          "Open the apps button in the header and choose Tickets.",
          "Press Open ticket. Enter a title and what happened.",
          "Pick the type and priority. Add a due date if the work has one.",
          "Type a name to assign it, and type a fixture name if the ticket belongs to a fixture.",
          "Attach a screenshot, photo, PDF, or log if it helps.",
        ],
      },
      {
        heading: "Work the ticket",
        steps: [
          "Open the ticket. The blue note says the next step.",
          "If it is unassigned, press Assign to me, or hand it to another person with a short note.",
          "The opener or an admin can press Edit details to fix the title, description, priority, or due date.",
          "In Activity, press Start when work begins.",
          "The assignee writes how it was fixed in the comment box and presses Resolve. An empty comment box cannot resolve the ticket. Earlier comments are not used.",
          "The opener or an admin then presses Close ticket.",
        ],
      },
      {
        heading: "Cancel, reopen, and find tickets",
        steps: [
          "Cancel ticket asks for a reason. Cancelled tickets leave the board. Find them with the Cancelled filter.",
          "To reopen, write why in the comment box, then press Reopen.",
          "Search by ticket number, such as T-4, or by fixture name. Filter by overdue, priority, or assignee.",
          "My tickets shows tickets you opened or that are assigned to you.",
          "KPI shows points. Analysis shows tickets by type, priority, status, and week.",
          "Completing a PM creates a closed PM ticket and awards 5 points. Weekly, biweekly, and monthly PMs all count the same. Filter type PM or open My tickets to see those completions. Voiding the PM takes the points back.",
        ],
      },
    ],
    links: [
      { label: "Open Tickets", path: "/dashboard/tickets" },
      { label: "How it works", path: "/dashboard/how-it-works?flow=tickets" },
    ],
    keywords: ["ticket", "bug", "task", "assign", "resolve", "kpi", "handoff", "overdue"],
    routes: ["/dashboard/tickets"],
  },
  {
    id: "customized-report",
    title: "Customized Report",
    icon: "📈",
    category: "Reports & Alerts",
    summary: "Build a filtered inventory report and export to CSV.",
    steps: [
      "Open Reports → Customized Report.",
      "Filter by project, test area, item name, or other available fields.",
      "Review the table results on screen.",
      "Click Download CSV to export the filtered data.",
    ],
    links: [
      { label: "Open Reports", path: "/dashboard/reports" },
      { label: "Customized Report", path: "/dashboard/reports/customized" },
    ],
    keywords: ["custom", "report", "export", "csv", "filter"],
    routes: ["/dashboard/reports/customized"],
  },
  {
    id: "pm-report",
    title: "Preventive Maintenance Report",
    icon: "🛠️",
    category: "Reports & Alerts",
    summary: "PMs passed, failed and overdue for any date range, by day, week or month.",
    steps: [
      "Open Reports → Preventive Maintenance Report.",
      "To see one week, pick it in Week (e.g. WW39 · Sep 21 – Sep 27) or step with ◀ ▶. The week is shown day by day.",
      "Or pick a Quick range (This week, Last week, Last 4 weeks, This month…) or type your own From → To date & time.",
      "Choose Group by: Daily, Weekly or Monthly. Weeks run Monday to Sunday (ISO work weeks).",
      "In the Weekly summary, click a week to open it day by day; in Monthly, click a month to open it week by week.",
      "Narrow it down with Project, Test area, PM type, Result (passed / failed) or Search (fixture, line, user).",
      "Top tiles: PMs completed, Passed (with pass rate), Failed, Overdue and PMs tracked. Click a tile to jump to its list.",
      "Each tile also compares with the previous week (or the same number of days before): ▲ / ▼ in green means better, red means worse.",
      "The summary table shows each day / week / month. 'Overdue at end' = PMs past their due date at the end of that period. The small ▲ / ▼ under Pass rate and Overdue compares with the row above.",
      "Every list shows the work week (WW) under the date, and every CSV has Year and Work Week columns so you can filter by week in Excel.",
      "Below it, switch between All PMs, Failed (with the failed tasks) and Overdue (due date, days overdue, last done). Click a fixture to open it.",
      "Click Download CSV on the summary or on the list to export it to Excel.",
      "Admins also see “By person”: PMs each person did, their pass rate, how many fixtures are assigned to them, how many are overdue and their On track %. Sort it or download it as CSV. The Overdue list shows who each fixture is assigned to.",
      "Note: paused fixtures are never counted as overdue. Weekly PM does not count as overdue; Biweekly and Monthly do.",
    ],
    links: [
      { label: "Open Reports", path: "/dashboard/reports" },
      { label: "PM Report", path: "/dashboard/reports/preventive-maintenance" },
    ],
    keywords: ["pm", "preventive", "preventative", "maintenance", "report", "passed", "failed", "overdue", "weekly", "monthly", "csv", "work week", "ww", "improvement", "compare", "person", "assigned", "compliance"],
    routes: ["/dashboard/reports/preventive-maintenance"],
  },
  {
    id: "profile-settings",
    title: "Profile & password",
    icon: "👤",
    category: "General",
    summary: "View your profile and change your login password.",
    sections: [
      {
        heading: "Profile",
        steps: [
          "Click your initials in the top-right corner.",
          "Select Profile to view your name and role.",
        ],
      },
      {
        heading: "Change password",
        steps: [
          "From the profile menu, choose Change Password.",
          "Enter your current password and a new password.",
          "Save — you stay signed in after a successful change.",
          "If your Super Admin gave you a temporary password, MMIS opens this page right after you sign in. Enter the temporary password as the current one, then choose your own. The new password must be different.",
        ],
      },
    ],
    links: [
      { label: "Profile", path: "/dashboard/profile" },
      { label: "Change Password", path: "/dashboard/change-password" },
    ],
    keywords: ["profile", "password", "account", "settings", "login"],
    routes: ["/dashboard/profile", "/dashboard/change-password"],
  },
  {
    id: "restock-edit-item",
    title: "Edit existing item (Restock)",
    icon: "✏️",
    category: "Workflows",
    summary: "Update quantity or details for an item already in inventory.",
    roles: ["admin"],
    steps: [
      "Restock → select project → select test area (if required).",
      "Search and click the existing item in the list.",
      "Update quantity, minimum stock, location, image, or other fields.",
      "Save — the item updates immediately for Request and Reports.",
    ],
    links: [{ label: "Start Restock", path: "/dashboard/restock" }],
    keywords: ["edit", "update", "existing", "quantity", "restock"],
    routes: ["/dashboard/restock/item"],
  },
  {
    id: "restock-add-stock",
    title: "Add new inventory item (Restock)",
    icon: "➕",
    category: "Workflows",
    summary: "Create a new part or consumable not yet in the system.",
    roles: ["admin"],
    steps: [
      "Restock → project → test area → Add New → New Inventory.",
      "Enter item name, part number, quantity, minimum stock, and unit.",
      "Add an optional image and description.",
      "Save — the item is available for Request immediately.",
    ],
    links: [{ label: "Add New Stock", path: "/dashboard/restock/project/add-new-stock" }],
    keywords: ["new", "create", "inventory", "add stock", "part"],
    routes: ["/dashboard/restock/project/add-new-stock"],
  },
  {
    id: "restock-add-fixture",
    title: "Add new fixture (Restock)",
    icon: "🔧",
    category: "Workflows",
    summary: "Register new fixture tooling for a project and test area.",
    roles: ["admin"],
    steps: [
      "Restock → project → test area → Add New → New Fixtures.",
      "Enter fixture name, ID, and related details.",
      "Set Status: Production, On Hold (with Warehouse / PM / N/A), or Development. On Hold and Development are not PM overdue.",
      "Save — the fixture appears when requesting items that require a fixture.",
    ],
    links: [{ label: "Add New Fixture", path: "/dashboard/restock/project/add-new-fixture" }],
    keywords: ["fixture", "tooling", "new", "create", "on hold", "development", "production"],
    routes: ["/dashboard/restock/project/add-new-fixture"],
  },
  {
    id: "view-sops",
    title: "Find SOPs and project documents",
    icon: "📄",
    category: "Documents",
    summary: "Search uploaded procedures and download files for your project.",
    steps: [
      "Open Documents from the sidebar.",
      "Filter by project, test area, or document type.",
      "Use Search Documents to find SOPs by file name or uploader.",
      "Download or preview supported file types.",
      "Admins can upload new SOPs from the Upload button.",
    ],
    links: [{ label: "Open Documents", path: "/dashboard/documents" }],
    keywords: ["sop", "document", "procedure", "manual", "download"],
  },
  {
    id: "contact-support",
    title: "Contact support",
    icon: "💬",
    category: "Troubleshooting",
    summary: "Escalate when guides do not resolve your issue.",
    steps: [
      "Note the page you were on and the exact error message.",
      "Check Project Documents for a related SOP.",
      "Contact your MMIS administrator for access or data issues.",
      "Contact IT for server or network problems.",
    ],
    links: [
      { label: "Browse Documents", path: "/dashboard/documents" },
      { label: "Dashboard", path: "/dashboard" },
    ],
    keywords: ["help", "support", "contact", "admin"],
  },
  {
    id: "super-admin",
    title: "Super Admin tools",
    icon: "🛡️",
    category: "Workflows",
    summary: "Manage users, assign PM fixtures, read the audit log and change system settings.",
    roles: ["superadmin"],
    sections: [
      {
        heading: "Users",
        steps: [
          "Open Super Admin from the sidebar, then the Users tab.",
          "People can also Create an account on the sign-in page. Self-signup always starts as Viewer, and every Super Admin gets a bell notification. Use Show Viewers, then Edit, to raise Access level to User, Admin, or Super Admin.",
          "Add user: enter name, badge, username and access level. A temporary password is filled in for you (click Generate for another, Copy to copy it). Give it to the person.",
          "With \"Ask them to choose their own password at next sign-in\" ticked (the default), they have to choose their own password before they can use MMIS. The list shows 🔒 Temp password until they do.",
          "Edit changes name, email, designation, shift or access level (Viewer, User, Admin, Super Admin).",
          "Viewer is view-only: they can open dashboards, reports, documents and fixture PM status, but can't request, return, record PMs or change anything. Their PM fixtures are unassigned.",
          "Reset password works the same way: a temporary password is generated, and the person must change it the next time they sign in (untick the box to skip that).",
          "Deactivate blocks login and unassigns their PM fixtures. History stays. Activate brings the account back.",
          "Access changes apply within about 30 seconds, without the person logging out.",
          "You can't remove your own Super Admin access, and MMIS always keeps at least one active Super Admin.",
        ],
      },
      {
        heading: "PM assignments",
        steps: [
          "Open the PM Assignments tab. Step 1: choose the project and test area.",
          "Step 2: choose the From and To fixture, then click Select. Everything in between (in name order) is ticked. Use + Add to selection for a second range, or tick rows in the table (Shift+click ticks everything between two rows).",
          "Step 3: choose the person. Their badge, designation, shift, email and current PM fixtures show from the database.",
          "Click Assign. Fixtures already assigned to someone else move to the new person (the bar warns you first). Unassign clears it.",
          "The person is notified right away: a 🔔 bell notification and a banner saying which fixtures are now theirs. If they have an email address in MMIS, they also get an email (turn this off in Settings).",
          "They see the fixtures under Fixture Maintenance → My PMs. Anyone who lost fixtures to someone else, or had them unassigned, is notified too.",
          "The assignee also shows on the PM To-do list (with an \"Assigned to me\" filter) and on the fixture page.",
          "Anyone can still record the PM. Assigning only shows who is responsible.",
        ],
      },
      {
        heading: "Workload and moving fixtures",
        steps: [
          "The Workload tab shows each person's PM fixtures: how many are overdue, due soon and up to date, and their On track % (fixtures not overdue, paused ones left out).",
          "People falling behind are listed first. The orange card lists PM fixtures nobody is responsible for. Click Assign them → to go to PM Assignments.",
          "Move fixtures (on a person's row) moves ALL of their fixtures to someone else in one step, e.g. when they leave, go on leave or change shift. Or click Unassign all instead.",
          "Both people are notified, and the move is written to the audit log.",
        ],
      },
      {
        heading: "Announcements",
        steps: [
          "The Announcements tab sends a message to everyone, or only to some access levels (e.g. Users and Admins).",
          "It shows in their 🔔 bell and as a purple banner until they click Got it. Tick \"Also send by email\" to email it too.",
          "Optionally pick a page for the Open button (e.g. My PMs or Documents).",
          "Sent announcements are listed below the form, with who sent them and to how many people.",
        ],
      },
      {
        heading: "PM checklists",
        steps: [
          "The Checklists tab edits the shared FBT, BSI, ICT (GL6 fixtures), and KEYSIGHT (i3070) task lists.",
          "A project can save its own list from a fixture PM tab with Edit checklist. That list is used for every fixture in the same project and test area.",
          "Change the wording, add or remove a task, or reorder them, then Save checklist.",
          "The next PM someone records uses the new list. PMs already recorded keep the tasks they had at the time.",
          "A task with an open issue can't be removed until that issue is resolved.",
          "Reset to built-in puts back the original list.",
        ],
      },
      {
        heading: "Audit log and deletes",
        steps: [
          "The Audit Log tab lists who changed what: restocks, item and fixture edits, transfers, document changes, PM void/edit/delete, pause/resume, user and setting changes.",
          "Only Super Admins can permanently delete PM records, documents, items and fixtures.",
          "Items and fixtures can only be deleted when they have no history. Otherwise leave them in place.",
        ],
      },
      {
        heading: "Settings",
        steps: [
          "PM tracking start date: 1 January 2027. PM records before that date stay in history and do not count toward weekly, biweekly, or monthly status. The first biweekly PM is due 15 January and becomes overdue on 16 January if it is still not done.",
          "Daily low-stock email: turn the 11:59 PM email to admins on or off.",
          "PM assignment email: turn off the email sent when fixtures are assigned (the in-app notification still goes out).",
          "Monday PM reminder: every Monday at 7:00 AM, each person gets a list of their fixtures that are overdue, due this week or never done.",
          "Overdue alerts to admins: every day at 7:30 AM, admins are told about assigned fixtures that have been overdue for at least the \"Days overdue before alerting admins\" setting. The assignee is told too. Each fixture is reported once per due date.",
          "Also email reminders and overdue alerts: when off, the Monday reminder and overdue alerts only go to the 🔔 bell.",
          "Use Send reminders now / Check for overdue PMs now to try them right away after saving.",
        ],
      },
    ],
    links: [{ label: "Open Super Admin", path: "/dashboard/super-admin" }],
    keywords: [
      "super admin", "superadmin", "user", "role", "access", "password", "temporary", "deactivate", "audit", "assign",
      "settings", "delete", "workload", "move", "reassign", "announcement", "reminder", "overdue", "checklist",
    ],
    routes: ["/dashboard/super-admin"],
  },
];

const DEFAULT_ROLES = ["admin", "user"];

export function getAllProjects() {
  return getProjects();
}

export function getDefaultProjects() {
  return DEFAULT_PROJECTS;
}

export function getTestAreaList() {
  return DEFAULT_TEST_AREAS;
}

export function getProjectsWithTestArea() {
  return DEFAULT_PROJECTS.filter((p) => !SKIP_TEST_AREA_PROJECTS.includes(p));
}

export function getProjectsWithoutTestArea() {
  return SKIP_TEST_AREA_PROJECTS;
}

export function getArticleById(id, role) {
  const article = HELP_ARTICLES.find((a) => a.id === id);
  if (!article) return null;
  if (!articleMatchesRole(article, role)) return null;
  return article;
}

export function getPageContextLabel(pathname) {
  if (pathname === "/dashboard" || pathname === "/dashboard/") return "Dashboard";
  if (pathname.startsWith("/dashboard/request/test-area")) return "Request — Test Area";
  if (pathname.startsWith("/dashboard/request/search")) return "Request — Search Items";
  if (pathname.startsWith("/dashboard/request/item")) return "Request — Item Details";
  if (pathname.startsWith("/dashboard/request")) return "Request — Project";
  if (pathname.startsWith("/dashboard/return/item")) return "Return — Item";
  if (pathname.startsWith("/dashboard/return")) return "Return";
  if (pathname.includes("/restock/item/") && pathname.includes("/edit")) return "Restock — Edit Item";
  if (pathname.startsWith("/dashboard/restock/project/add-new-stock")) return "Restock — New Inventory";
  if (pathname.startsWith("/dashboard/restock/project/add-new-fixture")) return "Restock — New Fixture";
  if (pathname.startsWith("/dashboard/restock/project/add-new")) return "Restock — Add New";
  if (pathname.startsWith("/dashboard/restock/items") || pathname.includes("/restock/item")) return "Restock — Select Item";
  if (pathname.startsWith("/dashboard/restock/test-area")) return "Restock — Test Area";
  if (pathname.startsWith("/dashboard/restock/project")) return "Restock — Project";
  if (pathname.startsWith("/dashboard/restock")) return "Restock";
  if (pathname.startsWith("/dashboard/alerts")) return "Low Stock";
  if (pathname.startsWith("/dashboard/reports/customized")) return "Reports — Customized";
  if (pathname.startsWith("/dashboard/reports/preventive-maintenance")) return "Reports — Preventive Maintenance";
  if (pathname.startsWith("/dashboard/reports")) return "Reports";
  if (pathname.startsWith("/dashboard/activity")) return "Activity History";
  if (pathname.startsWith("/dashboard/documents")) return "Project Documents";
  if (pathname.startsWith("/dashboard/how-it-works")) return "How it works";
  if (pathname.startsWith("/dashboard/transfer")) return "Transfer";
  if (pathname.startsWith("/dashboard/maintenance/dashboard")) return "Fixture Maintenance — PM Dashboard";
  if (pathname.startsWith("/dashboard/maintenance/test-area")) return "Fixture Maintenance — Test Area";
  if (pathname.startsWith("/dashboard/maintenance/work")) return "Fixture Maintenance — Select Fixture";
  if (pathname.startsWith("/dashboard/maintenance/fixture")) return "Fixture Maintenance — Fixture";
  if (pathname.startsWith("/dashboard/maintenance")) return "Fixture Maintenance — Project";
  if (pathname.startsWith("/dashboard/super-admin")) return "Super Admin";
  if (pathname.startsWith("/dashboard/profile")) return "Profile";
  if (pathname.startsWith("/dashboard/change-password")) return "Change Password";
  return "MMIS";
}

function articleMatchesRole(article, role) {
  const allowed = article.roles || DEFAULT_ROLES;
  if (!role) return true;
  const normalized = String(role).toLowerCase().replace(/[\s_-]/g, "");
  if (normalized === "viewer") return !article.roles || allowed.includes("viewer");
  return allowed.includes(normalized) || (normalized === "superadmin" && allowed.includes("admin"));
}

function articleMatchesRoute(article, pathname) {
  if (!article.routes?.length) return false;
  return article.routes.some((route) => {
    if (route === "/dashboard") {
      return pathname === "/dashboard" || pathname === "/dashboard/";
    }
    return pathname.startsWith(route);
  });
}

function articleMatchesQuery(article, query) {
  if (!query.trim()) return true;
  const branchText = (article.branches || [])
    .flatMap((b) => [b.label, b.description, ...(b.steps || [])])
    .join(" ");
  const sectionText = (article.sections || [])
    .flatMap((s) => [s.heading, ...(s.steps || [])])
    .join(" ");
  return textMatchesSearch(
    [
      article.title,
      article.summary,
      ...(article.steps || []),
      sectionText,
      branchText,
      ...(article.keywords || []),
      ...(article.showProjects ? DEFAULT_PROJECTS : []),
    ],
    query
  );
}

export function getContextualArticles(pathname, role) {
  const routeMatches = HELP_ARTICLES.filter(
    (a) => articleMatchesRole(a, role) && articleMatchesRoute(a, pathname)
  );
  if (routeMatches.length) return routeMatches;

  // Restock sub-routes: suggest the matching restock guide
  if (pathname.includes("/restock/item/") && pathname.includes("/edit")) {
    return HELP_ARTICLES.filter((a) => a.id === "restock-edit-item" && articleMatchesRole(a, role));
  }
  if (pathname.startsWith("/dashboard/restock/project/add-new-stock")) {
    return HELP_ARTICLES.filter((a) => a.id === "restock-add-stock" && articleMatchesRole(a, role));
  }
  if (pathname.startsWith("/dashboard/restock/project/add-new-fixture")) {
    return HELP_ARTICLES.filter((a) => a.id === "restock-add-fixture" && articleMatchesRole(a, role));
  }

  return routeMatches;
}

export function searchHelpArticles(query, role) {
  return HELP_ARTICLES.filter(
    (a) => articleMatchesRole(a, role) && articleMatchesQuery(a, query)
  );
}

export function getWorkflowCards(role) {
  return WORKFLOW_CARDS.filter((w) => articleMatchesRole({ roles: w.roles }, role));
}

export function getArticlesByCategory(role) {
  const articles = HELP_ARTICLES.filter((a) => articleMatchesRole(a, role));
  const grouped = {};
  for (const article of articles) {
    const cat = article.category || "Other";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(article);
  }
  return grouped;
}

export function getSuggestedPrompts(pathname, role) {
  const cards = getWorkflowCards(role).map((c) => c.title);
  const contextual = getContextualArticles(pathname, role).map((a) => a.title);
  const seen = new Set();
  return [...cards, ...contextual]
    .filter((t) => {
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    })
    .slice(0, 6);
}
