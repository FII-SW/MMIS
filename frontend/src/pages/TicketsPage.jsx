import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import API from "../api";
import { getTokenSession, isAdminUser, isViewerUser } from "../utils/auth";
import { formatDate, formatDateTimeCentral, plantDayKey } from "../utils/datetime";
import { openProtectedFile } from "../utils/files";
import { fixtureMatchesSearch } from "../utils/fixtureSearch";
import { textMatchesSearch } from "../utils/searchText";

const TYPES = [
  ["bug", "Bug"],
  ["task", "Task"],
  ["request", "Request"],
  ["pm", "PM"],
  ["inventory", "Inventory"],
  ["other", "Other"],
];
const PRIORITIES = [
  ["low", "Low"],
  ["medium", "Medium"],
  ["high", "High"],
  ["critical", "Critical"],
];
const COLUMNS = [
  ["open", "Open"],
  ["in_progress", "In progress"],
  ["resolved", "Resolved"],
];
const STATUS_STEPS = [
  ["open", "Open"],
  ["in_progress", "In progress"],
  ["resolved", "Resolved"],
  ["closed", "Closed"],
];
const TABS = [
  ["board", "Board"],
  ["mine", "My tickets"],
  ["kpi", "KPI"],
  ["analysis", "Analysis"],
];

const PRIORITY_TONE = {
  low: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200",
  medium: "bg-blue-100 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200",
  high: "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200",
  critical: "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200",
};

function labelOf(pairs, value) {
  return pairs.find(([id]) => id === value)?.[1] || value;
}

function formatWhen(value) {
  return formatDateTimeCentral(value);
}

function inResolvedColumn(ticket) {
  return ticket.status === "resolved" || ticket.status === "closed";
}

function FixturePicker({ fixtures, value, onChange }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const selectedFixture = fixtures.find((fixture) => String(fixture.fixture_id) === String(value || ""));
  const matches = fixtures.filter((fixture) => fixtureMatchesSearch(fixture, search));
  return (
    <div className="rounded-lg border border-slate-200 dark:border-gray-600">
      <input
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Type a fixture name"
        className={`w-full px-3 py-2 text-sm dark:bg-gray-900 dark:text-white ${open ? "rounded-t-lg border-b border-slate-200 dark:border-gray-600" : "rounded-lg"}`}
      />
      {!open && (
        <p className="border-t border-slate-200 px-3 py-2 text-sm text-slate-600 dark:border-gray-600 dark:text-gray-300">
          {selectedFixture ? selectedFixture.fixture_name : "No fixture"}
        </p>
      )}
      {open && (
        <div className="max-h-44 overflow-y-auto">
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setSearch("");
              setOpen(false);
            }}
            className={`flex w-full px-3 py-2 text-left text-sm ${
              !value ? "bg-blue-600 text-white" : "hover:bg-blue-50 dark:hover:bg-gray-700 dark:text-gray-100"
            }`}
          >
            No fixture
          </button>
          {matches.map((fixture) => {
            const selected = String(fixture.fixture_id) === String(value || "");
            return (
              <button
                key={fixture.fixture_id}
                type="button"
                onClick={() => {
                  onChange(fixture);
                  setSearch("");
                  setOpen(false);
                }}
                className={`flex w-full flex-col px-3 py-2 text-left text-sm ${
                  selected ? "bg-blue-600 text-white" : "hover:bg-blue-50 dark:hover:bg-gray-700 dark:text-gray-100"
                }`}
              >
                <span>{fixture.fixture_name}</span>
                <span className={`text-xs ${selected ? "text-blue-100" : "text-slate-400"}`}>
                  {[fixture.project_name, fixture.test_area].filter(Boolean).join(" · ")}
                </span>
              </button>
            );
          })}
          {matches.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">No matching fixture.</p>}
        </div>
      )}
    </div>
  );
}

function MetaItem({ label, children, tone = "" }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2 dark:bg-gray-900/60">
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{label}</p>
      <div className={`mt-0.5 text-sm font-semibold text-slate-800 dark:text-gray-100 ${tone}`}>{children}</div>
    </div>
  );
}

function PersonPicker({ people, value, onChange, excludeId }) {
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const selectedPerson = people.find((person) => String(person.employee_id) === String(value || ""));
  const matches = people.filter((person) => {
    if (excludeId && person.employee_id === excludeId) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return textMatchesSearch([person.employee_name, person.employee_username], search);
  });
  return (
    <div className="rounded-lg border border-slate-200 dark:border-gray-600">
      <input
        value={search}
        onChange={(event) => {
          setSearch(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Type a name to find a person"
        className={`w-full px-3 py-2 text-sm dark:bg-gray-900 dark:text-white ${open ? "rounded-t-lg border-b border-slate-200 dark:border-gray-600" : "rounded-lg"}`}
      />
      {selectedPerson && !open && (
        <p className="border-t border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 dark:border-gray-600 dark:text-gray-200">
          {selectedPerson.employee_name}
        </p>
      )}
      {open && (
        <div className="max-h-44 overflow-y-auto">
          {matches.map((person) => {
            const selected = String(person.employee_id) === String(value || "");
            return (
              <button
                key={person.employee_id}
                type="button"
                onClick={() => {
                  onChange(selected ? "" : String(person.employee_id));
                  setSearch("");
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                  selected ? "bg-blue-600 text-white" : "hover:bg-blue-50 dark:hover:bg-gray-700 dark:text-gray-100"
                }`}
              >
                <span>{person.employee_name}</span>
                {selected && <span className="text-xs font-semibold">Selected</span>}
              </button>
            );
          })}
          {matches.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">No matching person.</p>}
        </div>
      )}
    </div>
  );
}

function BarList({ rows }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  return (
    <div className="space-y-2">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="mb-0.5 flex justify-between text-xs text-slate-600 dark:text-gray-300">
            <span>{row.label}</span>
            <span className="font-semibold">{row.value}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-gray-700">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${(row.value / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

const EMPTY_FORM = {
  title: "",
  description: "",
  ticket_type: "bug",
  priority: "medium",
  project_name: "",
  test_area: "",
  fixture_id: "",
  assigned_to_employee_id: "",
  due_at: "",
};

export default function TicketsPage() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([id]) => id === params.get("tab")) ? params.get("tab") : "board";
  const selectedId = params.get("ticket");
  const viewer = isViewerUser();
  const admin = isAdminUser();
  const me = getTokenSession()?.employee_id;

  const [tickets, setTickets] = useState([]);
  const [people, setPeople] = useState([]);
  const [fixtures, setFixtures] = useState([]);
  const [detail, setDetail] = useState(null);
  const [kpi, setKpi] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState("");
  const [view, setView] = useState("board");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [comment, setComment] = useState("");
  const [handoffTo, setHandoffTo] = useState("");
  const [handoffNote, setHandoffNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [proofFiles, setProofFiles] = useState([]);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [descOpen, setDescOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ title: "", description: "", priority: "medium", due_at: "" });
  const startedFromFixture = useRef(false);
  const commentRef = useRef(null);

  const setTab = (next) => {
    const nextParams = new URLSearchParams(params);
    if (next === "board") nextParams.delete("tab");
    else nextParams.set("tab", next);
    setParams(nextParams);
  };

  const openTicket = (id) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set("ticket", String(id));
    setParams(nextParams);
  };

  const closeTicket = useCallback(() => {
    const nextParams = new URLSearchParams(params);
    nextParams.delete("ticket");
    setParams(nextParams);
    setDetail(null);
    setCancelOpen(false);
    setCancelReason("");
    setDescOpen(false);
    setEditing(false);
  }, [params, setParams]);

  const loadList = async () => {
    const res = await API.get("/tickets/", {
      params: {
        mine: tab === "mine" || undefined,
        ticket_type: typeFilter || undefined,
        q: query.trim() || undefined,
      },
    });
    setTickets(Array.isArray(res.data) ? res.data : []);
  };

  useEffect(() => {
    API.get("/tickets/people")
      .then((res) => setPeople(Array.isArray(res.data) ? res.data : []))
      .catch(() => setPeople([]));
    API.get("/fixtures/")
      .then((res) => setFixtures(Array.isArray(res.data) ? res.data : []))
      .catch(() => setFixtures([]));
  }, []);

  useEffect(() => {
    const fixtureId = params.get("fixture");
    if (!fixtureId || startedFromFixture.current) return;
    startedFromFixture.current = true;
    API.get(`/fixtures/${fixtureId}`)
      .then((res) => {
        const fixture = res.data;
        setForm((current) => ({
          ...current,
          fixture_id: String(fixture.fixture_id),
          project_name: fixture.project_name || current.project_name,
          test_area: fixture.test_area || current.test_area,
          ticket_type: "bug",
        }));
        if (params.get("new") === "1") setShowForm(true);
      })
      .catch(() => {
        startedFromFixture.current = false;
      });
  }, [params]);

  useEffect(() => {
    setError("");
    if (tab === "kpi") {
      API.get("/tickets/kpi")
        .then((res) => setKpi(res.data))
        .catch((err) => setError(err.response?.data?.detail || "Could not load KPI"));
      return;
    }
    if (tab === "analysis") {
      API.get("/tickets/analysis")
        .then((res) => setAnalysis(res.data))
        .catch((err) => setError(err.response?.data?.detail || "Could not load analysis"));
      return;
    }
    loadList().catch((err) => setError(err.response?.data?.detail || "Could not load tickets"));
  }, [tab, typeFilter, query]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    setDescOpen(false);
    API.get(`/tickets/${selectedId}`)
      .then((res) => setDetail(res.data))
      .catch((err) => setError(err.response?.data?.detail || "Could not open ticket"));
  }, [selectedId]);

  useEffect(() => {
    if (!detail && !showForm) return undefined;
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      if (detail) closeTicket();
      else setShowForm(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detail, showForm, closeTicket]);

  const visible = useMemo(() => {
    return tickets.filter((ticket) => {
      if (statusFilter === "resolved") {
        if (!inResolvedColumn(ticket)) return false;
      } else if (statusFilter === "overdue") {
        if (!ticket.overdue) return false;
      } else if (statusFilter) {
        if (ticket.status !== statusFilter) return false;
      } else if (ticket.status === "cancelled") {
        return false;
      }
      if (priorityFilter && ticket.priority !== priorityFilter) return false;
      if (assigneeFilter === "none" && ticket.assigned_to_employee_id) return false;
      if (assigneeFilter === "me" && Number(ticket.assigned_to_employee_id) !== Number(me)) return false;
      if (
        assigneeFilter &&
        assigneeFilter !== "none" &&
        assigneeFilter !== "me" &&
        String(ticket.assigned_to_employee_id || "") !== assigneeFilter
      ) {
        return false;
      }
      return true;
    });
  }, [tickets, statusFilter, priorityFilter, assigneeFilter, me]);

  const submitTicket = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await API.post("/tickets/", {
        ...form,
        assigned_to_employee_id: form.assigned_to_employee_id || null,
        fixture_id: form.fixture_id || null,
      });
      let proofError = "";
      if (proofFiles.length) {
        const body = new FormData();
        proofFiles.forEach((file) => body.append("files", file));
        try {
          await API.post(`/tickets/${res.data.ticket_id}/files`, body);
        } catch (err) {
          proofError = err.response?.data?.detail || "Ticket opened, but the proof could not be attached";
        }
      }
      setShowForm(false);
      setForm(EMPTY_FORM);
      setProofFiles([]);
      await loadList();
      openTicket(res.data.ticket_id);
      if (proofError) setError(proofError);
    } catch (err) {
      setError(err.response?.data?.detail || "Could not open the ticket");
    } finally {
      setSaving(false);
    }
  };

  const patchTicket = async (body) => {
    if (!detail) return;
    setSaving(true);
    setError("");
    try {
      const res = await API.patch(`/tickets/${detail.ticket_id}`, body);
      setDetail(res.data);
      setComment("");
      setHandoffNote("");
      setHandoffTo("");
      if (tab === "board" || tab === "mine") await loadList();
      return true;
    } catch (err) {
      setError(err.response?.data?.detail || "Could not update the ticket");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const sendComment = async (event) => {
    event.preventDefault();
    if (!detail || !comment.trim()) return;
    setSaving(true);
    try {
      const res = await API.post(`/tickets/${detail.ticket_id}/comments`, { body: comment.trim() });
      setDetail(res.data);
      setComment("");
    } catch (err) {
      setError(err.response?.data?.detail || "Could not add the comment");
    } finally {
      setSaving(false);
    }
  };

  const canAssign = !viewer;
  const samePerson = (left, right) => left != null && right != null && Number(left) === Number(right);
  const isAssignee = detail && samePerson(detail.assigned_to_employee_id, me);
  const isOpener = detail && samePerson(detail.opened_by_employee_id, me);
  const resolutionNote = comment.trim();
  const canHandOff = detail && canAssign && (admin || isOpener || isAssignee);
  const canResolve = detail && (admin || isAssignee);
  const canClose = detail && (admin || isOpener);
  const canStart = detail && (admin || isAssignee || isOpener);
  const canEditDetails = detail && !detail.pm_id && (admin || isOpener) && detail.status !== "cancelled" && detail.status !== "closed";
  const nextStep =
    detail?.status === "open"
      ? canStart
        ? "Next: press Start in Activity when work begins."
        : "Next: the assignee, opener, or an admin can start this ticket."
      : detail?.status === "in_progress"
        ? canResolve
          ? "Next: write how it was fixed in Activity, then press Resolve."
          : "Next: the assignee or an admin resolves this ticket in Activity."
        : detail?.status === "resolved"
          ? canClose
            ? "Next: press Close ticket in Activity if the fix is accepted."
            : "Next: the opener or an admin closes this resolved ticket."
          : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Tickets</h1>
          <p className="text-sm text-slate-500 dark:text-gray-400">
            Open a bug or task, assign it, and score the person who resolves it.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm(true)}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Open ticket
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-full px-3 py-1 text-sm font-semibold ${
              tab === id
                ? "bg-blue-600 text-white"
                : "border border-slate-200 bg-white text-slate-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </p>
      )}

      {(tab === "board" || tab === "mine") && (
        <>
          <div className="flex flex-wrap gap-2">
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search T-4, title, fixture, or description"
              className="min-w-[220px] flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
            />
            <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
              <option value="">All types</option>
              {TYPES.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="in_progress">In progress</option>
              <option value="resolved">Resolved and closed</option>
              <option value="closed">Closed only</option>
              <option value="cancelled">Cancelled</option>
              <option value="overdue">Overdue</option>
            </select>
            <select value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
              <option value="">All priorities</option>
              {PRIORITIES.map(([id, label]) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
            <select value={assigneeFilter} onChange={(event) => setAssigneeFilter(event.target.value)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
              <option value="">Anyone</option>
              <option value="me">Assigned to me</option>
              <option value="none">Unassigned</option>
              {people.map((person) => (
                <option key={person.employee_id} value={person.employee_id}>{person.employee_name}</option>
              ))}
            </select>
            <button type="button" onClick={() => setView(view === "board" ? "list" : "board")} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold dark:border-gray-600 dark:text-gray-200">
              {view === "board" ? "List" : "Board"}
            </button>
          </div>

          {view === "list" || statusFilter === "cancelled" ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-700 dark:bg-gray-800">
              <table className="min-w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500 dark:bg-gray-900 dark:text-gray-400">
                  <tr>
                    <th className="px-3 py-2">Ticket</th>
                    <th className="px-3 py-2">Title</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Priority</th>
                    <th className="px-3 py-2">Assignee</th>
                    <th className="px-3 py-2">Due</th>
                    <th className="px-3 py-2">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((ticket) => (
                    <tr key={ticket.ticket_id} className="cursor-pointer border-t border-slate-100 hover:bg-blue-50 dark:border-gray-700 dark:hover:bg-gray-700" onClick={() => openTicket(ticket.ticket_id)}>
                      <td className="px-3 py-2 font-semibold">T-{ticket.ticket_id}</td>
                      <td className="px-3 py-2">
                        {ticket.title}
                        {ticket.fixture_name ? <span className="mt-0.5 block text-xs text-slate-400">{ticket.fixture_name}</span> : null}
                      </td>
                      <td className="px-3 py-2 capitalize">{ticket.status.replace("_", " ")}</td>
                      <td className="px-3 py-2 capitalize">{ticket.priority}</td>
                      <td className="px-3 py-2">{ticket.assigned_to_name || "Unassigned"}</td>
                      <td className="px-3 py-2">{ticket.due_at ? formatDate(ticket.due_at) : "—"}</td>
                      <td className="px-3 py-2">{formatWhen(ticket.updated_at || ticket.created_at)}</td>
                    </tr>
                  ))}
                  {visible.length === 0 && (
                    <tr><td className="px-3 py-4 text-slate-400" colSpan={7}>No tickets match these filters.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
          <div className="grid gap-3 lg:grid-cols-3">
            {COLUMNS.map(([status, label]) => {
              const rows = visible.filter((ticket) => (status === "resolved" ? inResolvedColumn(ticket) : ticket.status === status));
              return (
                <section key={status} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-gray-700 dark:bg-gray-900/40">
                  <h2 className="mb-1 text-sm font-bold text-slate-700 dark:text-gray-200">
                    {label} <span className="font-medium text-slate-400">{rows.length}</span>
                  </h2>
                  {status === "resolved" && (
                    <p className="mb-2 text-[11px] text-slate-400">Closed tickets stay here.</p>
                  )}
                  <div className="space-y-2">
                    {rows.map((ticket) => (
                      <button
                        key={ticket.ticket_id}
                        type="button"
                        onClick={() => openTicket(ticket.ticket_id)}
                        className={`w-full rounded-lg border bg-white p-3 text-left shadow-sm hover:border-blue-300 dark:bg-gray-800 ${
                          ticket.overdue ? "border-rose-300 dark:border-rose-800" : "border-slate-200 dark:border-gray-700"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-400">T-{ticket.ticket_id}</span>
                          <span className="flex items-center gap-1">
                            {ticket.overdue && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">Overdue</span>
                            )}
                            {ticket.status === "closed" && (
                              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 dark:bg-slate-700 dark:text-slate-100">Closed</span>
                            )}
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${PRIORITY_TONE[ticket.priority]}`}>
                              {ticket.priority}
                            </span>
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-gray-100">{ticket.title}</p>
                        {ticket.pm_id && <p className="mt-1 text-[11px] font-semibold text-teal-700">PM completion</p>}
                        <p className="mt-1 text-xs text-slate-500">
                          {labelOf(TYPES, ticket.ticket_type)}
                          {ticket.assigned_to_name ? ` · ${ticket.assigned_to_name}` : " · Unassigned"}
                          {ticket.fixture_name ? ` · ${ticket.fixture_name}` : ""}
                        </p>
                        <p className={`mt-1 text-[11px] ${ticket.overdue ? "font-semibold text-rose-600" : "text-slate-400"}`}>
                          {ticket.opened_by_name ? `Opened by ${ticket.opened_by_name}` : ""}
                          {ticket.due_at ? ` · Due ${formatDate(ticket.due_at)}` : ""}
                        </p>
                      </button>
                    ))}
                    {rows.length === 0 && <p className="text-xs text-slate-400">None</p>}
                  </div>
                </section>
              );
            })}
          </div>
          )}
        </>
      )}

      {tab === "kpi" && kpi && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ["Points this month", kpi.me?.points_month ?? 0],
              ["Points total", kpi.me?.points_total ?? 0],
              ["Resolved", kpi.me?.resolved ?? 0],
              ["Open assigned to me", kpi.me?.open_assigned ?? 0],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-gray-700 dark:bg-gray-800">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500 dark:bg-gray-900 dark:text-gray-400">
                <tr>
                  <th className="px-3 py-2">Person</th>
                  <th className="px-3 py-2">This month</th>
                  <th className="px-3 py-2">Total</th>
                  <th className="px-3 py-2">Resolved</th>
                  <th className="px-3 py-2">Open</th>
                  <th className="px-3 py-2">Avg hours</th>
                </tr>
              </thead>
              <tbody>
                {kpi.leaderboard.map((row) => (
                  <tr key={row.employee_id} className="border-t border-slate-100 dark:border-gray-700">
                    <td className="px-3 py-2 font-medium text-slate-800 dark:text-gray-100">{row.employee_name}</td>
                    <td className="px-3 py-2">{row.points_month}</td>
                    <td className="px-3 py-2">{row.points_total}</td>
                    <td className="px-3 py-2">{row.resolved}</td>
                    <td className="px-3 py-2">{row.open_assigned}</td>
                    <td className="px-3 py-2">{row.avg_resolve_hours ?? "—"}</td>
                  </tr>
                ))}
                {kpi.leaderboard.length === 0 && (
                  <tr>
                    <td className="px-3 py-4 text-slate-400" colSpan={6}>
                      No points yet. Resolve a ticket to start the board.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600 dark:text-gray-300">
            {(kpi.rules || []).map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
      )}

      {tab === "analysis" && analysis && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <p className="text-xs font-semibold uppercase text-slate-400">All tickets</p>
            <p className="text-3xl font-bold text-slate-900 dark:text-white">{analysis.total}</p>
            <p className="mt-1 text-sm text-slate-500">
              {analysis.overdue} overdue · average resolve {analysis.avg_resolve_hours ?? "—"} hours
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <h2 className="mb-3 text-sm font-bold">Opened and resolved by week</h2>
            <div className="space-y-2">
              {analysis.weeks.map((week) => (
                <div key={week.week_start} className="flex items-center justify-between text-sm">
                  <span className="text-slate-500">{week.week_start}</span>
                  <span>
                    {week.opened} opened · {week.resolved} resolved
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <h2 className="mb-3 text-sm font-bold">By type</h2>
            <BarList rows={TYPES.map(([id, label]) => ({ label, value: analysis.by_type[id] || 0 }))} />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
            <h2 className="mb-3 text-sm font-bold">By priority</h2>
            <BarList rows={PRIORITIES.map(([id, label]) => ({ label, value: analysis.by_priority[id] || 0 }))} />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800 lg:col-span-2">
            <h2 className="mb-3 text-sm font-bold">By status</h2>
            <BarList
              rows={Object.entries(analysis.by_status).map(([id, value]) => ({
                label: id.replace("_", " "),
                value,
              }))}
            />
          </div>
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={submitTicket} className="max-h-[92vh] w-full max-w-3xl space-y-3 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">Open a ticket</h2>
            <input
              required
              minLength={3}
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder="Title"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
            />
            <textarea
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              placeholder="What happened, and what should be done"
              rows={4}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={form.ticket_type}
                onChange={(event) => setForm({ ...form, ticket_type: event.target.value })}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
              >
                {TYPES.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <select
                value={form.priority}
                onChange={(event) => setForm({ ...form, priority: event.target.value })}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
              >
                {PRIORITIES.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                value={form.project_name}
                onChange={(event) => setForm({ ...form, project_name: event.target.value })}
                placeholder="Project (optional)"
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
              />
              <input
                value={form.test_area}
                onChange={(event) => setForm({ ...form, test_area: event.target.value })}
                placeholder="Test area (optional)"
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
              />
              <label className="text-xs font-semibold text-slate-500">
                Due date (optional)
                <input
                  type="date"
                  value={form.due_at}
                  onChange={(event) => setForm({ ...form, due_at: event.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-normal text-slate-800 dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                />
              </label>
            </div>
            <div>
              <p className="mb-1 text-xs font-semibold text-slate-500">Fixture (optional)</p>
              <FixturePicker
                fixtures={fixtures}
                value={form.fixture_id}
                onChange={(fixture) =>
                  setForm({
                    ...form,
                    fixture_id: fixture ? String(fixture.fixture_id) : "",
                    project_name: fixture?.project_name || form.project_name,
                    test_area: fixture?.test_area || form.test_area,
                  })
                }
              />
            </div>
            {canAssign && (
              <div>
                <p className="mb-1 text-xs font-semibold text-slate-500">Assign to</p>
                <PersonPicker
                  people={people}
                  value={form.assigned_to_employee_id}
                  onChange={(id) => setForm({ ...form, assigned_to_employee_id: id })}
                />
              </div>
            )}
            <label className="block text-xs font-semibold text-slate-500">
              Proof (screenshot, photo, PDF, or log)
              <input
                type="file"
                multiple
                onChange={(event) => setProofFiles(Array.from(event.target.files || []))}
                className="mt-1 block w-full text-sm"
              />
            </label>
            {proofFiles.length > 0 && (
              <p className="text-xs text-slate-500">{proofFiles.length} file(s) will be attached.</p>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600">
                Close form
              </button>
              <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                Open ticket
              </button>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 p-3"
          onClick={closeTicket}
        >
          <aside
            className="max-h-[94vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800 sm:p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-400">T-{detail.ticket_id}</p>
                <h2 className="text-xl font-bold text-slate-900 dark:text-white">{detail.title}</h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
                    {detail.status.replace("_", " ")}
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${PRIORITY_TONE[detail.priority] || PRIORITY_TONE.medium}`}>
                    {detail.priority}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-slate-600 dark:bg-gray-700 dark:text-gray-200">
                    {labelOf(TYPES, detail.ticket_type)}
                  </span>
                  {detail.overdue && (
                    <span className="rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-rose-700">Overdue</span>
                  )}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap justify-end gap-2">
                {canEditDetails && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditForm({
                        title: detail.title || "",
                        description: detail.description || "",
                        priority: detail.priority || "medium",
                        due_at: plantDayKey(detail.due_at) || "",
                      });
                      setEditing(true);
                    }}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-600 dark:border-gray-600 dark:text-gray-200"
                  >
                    Edit details
                  </button>
                )}
                <button type="button" onClick={closeTicket} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-600 dark:border-gray-600 dark:text-gray-200">
                  Back to board
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-1">
              {STATUS_STEPS.map(([id, label], index) => {
                const order = STATUS_STEPS.findIndex(([step]) => step === detail.status);
                const current = detail.status !== "cancelled" && index === order;
                const done = detail.status !== "cancelled" && index < order;
                return (
                  <span key={id} className="flex items-center gap-1">
                    {index > 0 && <span className={`h-px w-4 ${done || current ? "bg-blue-300" : "bg-slate-200 dark:bg-gray-600"}`} />}
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        current
                          ? "bg-blue-600 text-white"
                          : done
                            ? "bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-200"
                            : "bg-slate-100 text-slate-500 dark:bg-gray-700 dark:text-gray-300"
                      }`}
                    >
                      {label}
                    </span>
                  </span>
                );
              })}
              {detail.status === "cancelled" && (
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-700">Cancelled</span>
              )}
            </div>
            {detail.pm_id && (
              <p className="mt-3 rounded-lg border border-teal-100 bg-teal-50 px-3 py-2 text-sm text-teal-900 dark:border-teal-900 dark:bg-teal-950/30 dark:text-teal-100">
                This closed ticket was created when the PM was completed. It counts toward KPI. Void the PM record to reverse the points.
              </p>
            )}
            {nextStep && !detail.pm_id && (
              <p className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100">
                {nextStep}
              </p>
            )}
            {editing && (
              <form
                className="mt-3 space-y-2 rounded-xl border border-slate-200 p-3 dark:border-gray-700"
                onSubmit={async (event) => {
                  event.preventDefault();
                  const ok = await patchTicket({
                    title: editForm.title,
                    description: editForm.description,
                    priority: editForm.priority,
                    due_at: editForm.due_at,
                  });
                  if (ok) setEditing(false);
                }}
              >
                <p className="text-xs font-semibold text-slate-500">Edit ticket details</p>
                <input
                  required
                  minLength={3}
                  value={editForm.title}
                  onChange={(event) => setEditForm({ ...editForm, title: event.target.value })}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                />
                <textarea
                  value={editForm.description}
                  onChange={(event) => setEditForm({ ...editForm, description: event.target.value })}
                  rows={3}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={editForm.priority}
                    onChange={(event) => setEditForm({ ...editForm, priority: event.target.value })}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                  >
                    {PRIORITIES.map(([id, label]) => (
                      <option key={id} value={id}>{label}</option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={editForm.due_at}
                    onChange={(event) => setEditForm({ ...editForm, due_at: event.target.value })}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                  />
                </div>
                <div className="flex gap-2">
                  <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                    Save details
                  </button>
                  <button type="button" onClick={() => setEditing(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-600">
                    Cancel edit
                  </button>
                </div>
              </form>
            )}
            <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
            <div>
            <div className="rounded-xl border border-slate-200 p-3 dark:border-gray-700">
              <p className={`whitespace-pre-wrap text-sm leading-6 text-slate-700 dark:text-gray-300 ${!descOpen && (detail.description || "").length > 280 ? "line-clamp-4" : ""}`}>
                {detail.description || "No description."}
              </p>
              {(detail.description || "").length > 280 && (
                <button type="button" onClick={() => setDescOpen((open) => !open)} className="mt-2 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-300">
                  {descOpen ? "Show less" : "Read full description"}
                </button>
              )}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
              <MetaItem label="Opened by">{detail.opened_by_name || "—"}</MetaItem>
              <MetaItem label="Assigned">
                <span className="flex flex-wrap items-center gap-2">
                  {detail.assigned_to_name || "Unassigned"}
                  {canHandOff && !detail.assigned_to_employee_id && me && detail.status !== "closed" && detail.status !== "cancelled" && detail.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => patchTicket({ assigned_to_employee_id: me })}
                      className="rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white"
                    >
                      Assign to me
                    </button>
                  )}
                </span>
              </MetaItem>
              <MetaItem label="Due" tone={detail.overdue ? "text-rose-700 dark:text-rose-300" : ""}>
                {detail.due_at ? formatDate(detail.due_at) : "—"}
              </MetaItem>
              {detail.project_name && <MetaItem label="Project">{detail.project_name}</MetaItem>}
              {detail.test_area && <MetaItem label="Area">{detail.test_area}</MetaItem>}
              {detail.fixture_id && (
                <MetaItem label="Fixture">
                  <button
                    type="button"
                    onClick={() => window.open(`/dashboard/maintenance/fixture/${detail.fixture_id}`, "_blank", "noopener,noreferrer")}
                    className="font-semibold text-blue-700 hover:underline dark:text-blue-300"
                  >
                    {detail.fixture_name || `Fixture ${detail.fixture_id}`}
                  </button>
                </MetaItem>
              )}
            </div>

            {canHandOff && !detail.pm_id && detail.status !== "closed" && detail.status !== "cancelled" && detail.status !== "resolved" && (
              <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-gray-700 dark:bg-gray-900/40">
                <p className="text-xs font-semibold text-slate-600 dark:text-gray-300">Hand off to another person</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Now with {detail.assigned_to_name || "nobody"}. Type a name, add a note, then hand it off.
                </p>
                <div className="mt-2">
                  <PersonPicker
                    people={people}
                    value={handoffTo}
                    excludeId={detail.assigned_to_employee_id}
                    onChange={setHandoffTo}
                  />
                </div>
                <textarea
                  value={handoffNote}
                  onChange={(event) => setHandoffNote(event.target.value)}
                  placeholder="What should the next person know?"
                  rows={2}
                  className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                />
                <button
                  type="button"
                  disabled={saving || !handoffTo}
                  onClick={() =>
                    patchTicket({
                      assigned_to_employee_id: Number(handoffTo),
                      handoff_note: handoffNote,
                    })
                  }
                  className="mt-2 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Hand off
                </button>
              </div>
            )}

            <div className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-gray-700">
              <p className="text-xs font-semibold text-slate-500">Proof</p>
              <div className="mt-2 space-y-1">
                {(detail.files || []).map((file) => (
                  <button
                    key={file.file_id}
                    type="button"
                    onClick={() => openProtectedFile(`/tickets/files/${file.file_id}`)}
                    className="block text-left text-sm font-semibold text-blue-700 hover:underline dark:text-blue-300"
                  >
                    {file.filename}
                  </button>
                ))}
                {(detail.files || []).length === 0 && <p className="text-xs text-slate-400">No proof attached yet.</p>}
              </div>
              {detail.status !== "cancelled" && (
                <label className="mt-2 block text-xs font-semibold text-slate-500">
                  Add proof
                  <input
                    type="file"
                    multiple
                    className="mt-1 block w-full text-sm"
                    onChange={async (event) => {
                      const chosen = Array.from(event.target.files || []);
                      event.target.value = "";
                      if (!chosen.length) return;
                      const body = new FormData();
                      chosen.forEach((file) => body.append("files", file));
                      setSaving(true);
                      setError("");
                      try {
                        const res = await API.post(`/tickets/${detail.ticket_id}/files`, body);
                        setDetail(res.data);
                      } catch (err) {
                        setError(err.response?.data?.detail || "Could not attach the proof");
                      } finally {
                        setSaving(false);
                      }
                    }}
                  />
                </label>
              )}
            </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-gray-700 dark:bg-gray-900/40 lg:sticky lg:top-0 lg:self-start">
            <h3 className="text-sm font-bold text-slate-800 dark:text-gray-100">Activity</h3>
            {error && (
              <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                {error}
              </p>
            )}
            <form onSubmit={sendComment} className="mt-2 space-y-2">
              <textarea
                ref={commentRef}
                value={comment}
                onChange={(event) => {
                  setComment(event.target.value);
                  if (error) setError("");
                }}
                placeholder={
                  detail.status === "resolved" || detail.status === "closed" || detail.status === "cancelled"
                    ? "Why are you reopening this?"
                    : canResolve
                      ? "Write how you resolved it, then press Resolve"
                      : "Add a comment"
                }
                rows={3}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
              />
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">
                  Add comment
                </button>
                {canStart && !detail.pm_id && detail.status === "open" && (
                  <button type="button" disabled={saving} onClick={() => patchTicket({ status: "in_progress" })} className="rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white">
                    Start
                  </button>
                )}
                {canResolve && !detail.pm_id && (detail.status === "open" || detail.status === "in_progress") && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      if (resolutionNote.length < 3) {
                        setError("Write how it was resolved in the comment box, then press Resolve.");
                        commentRef.current?.focus();
                        return;
                      }
                      patchTicket({ status: "resolved", resolution_note: resolutionNote });
                    }}
                    className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    Resolve
                  </button>
                )}
                {canClose && !detail.pm_id && detail.status === "resolved" && (
                  <button type="button" disabled={saving} onClick={() => patchTicket({ status: "closed" })} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">
                    Close ticket
                  </button>
                )}
                {canClose && !detail.pm_id && (detail.status === "resolved" || detail.status === "closed") && (
                  <button
                    type="button"
                    disabled={saving || comment.trim().length < 3}
                    onClick={() => patchTicket({ status: "open", reopen_note: comment })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
                  >
                    Reopen
                  </button>
                )}
                {canClose && !detail.pm_id && (detail.status === "open" || detail.status === "in_progress") && (
                  <button type="button" disabled={saving} onClick={() => setCancelOpen(true)} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700">
                    Cancel ticket
                  </button>
                )}
                {canClose && !detail.pm_id && detail.status === "cancelled" && (
                  <button
                    type="button"
                    disabled={saving || comment.trim().length < 3}
                    onClick={() => patchTicket({ status: "open", reopen_note: comment })}
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-50"
                  >
                    Reopen cancelled ticket
                  </button>
                )}
              </div>
              {canResolve && !detail.pm_id && (detail.status === "open" || detail.status === "in_progress") && (
                <p className="text-xs text-slate-500">
                  {comment.trim().length >= 3
                    ? "Press Resolve to save this note and mark the ticket resolved. Close ticket appears after that."
                    : "Write how it was resolved in the comment box, then press Resolve. Earlier comments are not used. Close ticket appears after the ticket is resolved."}
                </p>
              )}
              {!canResolve && !detail.pm_id && (detail.status === "open" || detail.status === "in_progress") && (
                <p className="text-xs text-slate-500">The assignee or an admin can resolve this ticket.</p>
              )}
              {(detail.status === "resolved" || detail.status === "closed" || detail.status === "cancelled") && canClose && comment.trim().length < 3 && (
                <p className="text-xs text-slate-500">Write why you are reopening this, then press Reopen.</p>
              )}
              {detail.status === "cancelled" && (
                <p className="text-xs text-slate-500">Write why in the comment box, then reopen. Find cancelled tickets with the Cancelled status filter.</p>
              )}
            </form>
            {cancelOpen && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/30">
                <p className="text-sm font-semibold text-rose-800 dark:text-rose-200">Cancel this ticket?</p>
                <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">It leaves the open board. You can reopen it later.</p>
                <textarea
                  value={cancelReason}
                  onChange={(event) => setCancelReason(event.target.value)}
                  placeholder="Why is this ticket being cancelled?"
                  rows={2}
                  className="mt-2 w-full rounded-lg border border-rose-200 px-3 py-2 text-sm dark:border-rose-900 dark:bg-gray-900 dark:text-white"
                />
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={async () => {
                      const ok = await patchTicket({ status: "cancelled", cancel_note: cancelReason });
                      if (ok) {
                        setCancelOpen(false);
                        setCancelReason("");
                      }
                    }}
                    className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Yes, cancel ticket
                  </button>
                  <button type="button" onClick={() => setCancelOpen(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold">
                    Keep ticket
                  </button>
                </div>
              </div>
            )}
            <div className="mt-3 max-h-72 space-y-2 overflow-y-auto">
              {(detail.activity || []).map((row) => {
                const tone =
                  row.kind === "resolution"
                    ? "bg-emerald-50 dark:bg-emerald-950/40"
                    : row.kind === "handoff"
                      ? "bg-blue-50 dark:bg-blue-950/40"
                        : row.kind === "reopen"
                        ? "bg-amber-50 dark:bg-amber-950/40"
                        : row.kind === "cancel"
                          ? "bg-rose-50 dark:bg-rose-950/40"
                          : row.kind === "comment"
                            ? "bg-slate-50 dark:bg-gray-900"
                            : "bg-transparent px-0";
                const label =
                  row.kind === "resolution"
                    ? "Resolved"
                    : row.kind === "handoff"
                      ? "Handoff"
                      : row.kind === "reopen"
                        ? "Reopened"
                        : row.kind === "cancel"
                          ? "Cancelled"
                          : row.kind === "comment"
                            ? "Comment"
                            : null;
                return (
                  <div key={row.id} className={`rounded-lg px-3 py-2 text-sm ${tone}`}>
                    <p className="text-xs font-semibold text-slate-500">
                      {label ? `${label} · ` : ""}
                      {row.employee_name || "MMIS"} · {formatWhen(row.created_at)}
                    </p>
                    <p className="text-slate-700 dark:text-gray-200">{row.body}</p>
                  </div>
                );
              })}
              {(detail.activity || []).length === 0 && (
                <p className="text-xs text-slate-400">No activity yet.</p>
              )}
            </div>
            {(detail.points || []).length > 0 && (
              <div className="mt-4 text-xs text-slate-500">
                {detail.points.map((row, index) => (
                  <p key={`${row.created_at}-${index}`}>
                    {row.points > 0 ? "+" : ""}
                    {row.points} · {row.reason}
                  </p>
                ))}
              </div>
            )}
            </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
