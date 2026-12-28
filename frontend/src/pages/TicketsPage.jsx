import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import API from "../api";
import { getTokenSession, isAdminUser, isViewerUser } from "../utils/auth";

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
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString();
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
  const [detail, setDetail] = useState(null);
  const [kpi, setKpi] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [comment, setComment] = useState("");
  const [handoffTo, setHandoffTo] = useState("");
  const [handoffNote, setHandoffNote] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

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

  const closeTicket = () => {
    const nextParams = new URLSearchParams(params);
    nextParams.delete("ticket");
    setParams(nextParams);
    setDetail(null);
  };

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
  }, []);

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
    API.get(`/tickets/${selectedId}`)
      .then((res) => setDetail(res.data))
      .catch((err) => setError(err.response?.data?.detail || "Could not open ticket"));
  }, [selectedId]);

  const visible = useMemo(
    () => tickets.filter((ticket) => ticket.status !== "cancelled"),
    [tickets]
  );

  const submitTicket = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await API.post("/tickets/", {
        ...form,
        assigned_to_employee_id: form.assigned_to_employee_id || null,
      });
      setShowForm(false);
      setForm(EMPTY_FORM);
      await loadList();
      openTicket(res.data.ticket_id);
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
    } catch (err) {
      setError(err.response?.data?.detail || "Could not update the ticket");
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
  const isAssignee = detail && detail.assigned_to_employee_id === me;
  const isOpener = detail && detail.opened_by_employee_id === me;
  const canHandOff = detail && canAssign && (admin || isOpener || isAssignee);
  const canResolve = detail && (admin || isAssignee);
  const canClose = detail && (admin || isOpener);
  const canStart = detail && (admin || isAssignee || isOpener);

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
              placeholder="Search title or description"
              className="min-w-[220px] flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
            />
            <select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
            >
              <option value="">All types</option>
              {TYPES.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 lg:grid-cols-4">
            {COLUMNS.map(([status, label]) => {
              const rows = visible.filter((ticket) => ticket.status === status);
              return (
                <section key={status} className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-gray-700 dark:bg-gray-900/40">
                  <h2 className="mb-2 text-sm font-bold text-slate-700 dark:text-gray-200">
                    {label} <span className="font-medium text-slate-400">{rows.length}</span>
                  </h2>
                  <div className="space-y-2">
                    {rows.map((ticket) => (
                      <button
                        key={ticket.ticket_id}
                        type="button"
                        onClick={() => openTicket(ticket.ticket_id)}
                        className="w-full rounded-lg border border-slate-200 bg-white p-3 text-left shadow-sm hover:border-blue-300 dark:border-gray-700 dark:bg-gray-800"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-400">T-{ticket.ticket_id}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${PRIORITY_TONE[ticket.priority]}`}>
                            {ticket.priority}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-gray-100">{ticket.title}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {labelOf(TYPES, ticket.ticket_type)}
                          {ticket.assigned_to_name ? ` · ${ticket.assigned_to_name}` : " · Unassigned"}
                          {ticket.overdue ? " · Overdue" : ""}
                        </p>
                      </button>
                    ))}
                    {rows.length === 0 && <p className="text-xs text-slate-400">None</p>}
                  </div>
                </section>
              );
            })}
          </div>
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
          <form onSubmit={submitTicket} className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-800">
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
              <input
                type="date"
                value={form.due_at}
                onChange={(event) => setForm({ ...form, due_at: event.target.value })}
                className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
              />
              {canAssign && (
                <select
                  value={form.assigned_to_employee_id}
                  onChange={(event) => setForm({ ...form, assigned_to_employee_id: event.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                >
                  <option value="">Unassigned</option>
                  {people.map((person) => (
                    <option key={person.employee_id} value={person.employee_id}>
                      {person.employee_name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                Open ticket
              </button>
            </div>
          </form>
        </div>
      )}

      {detail && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/40">
          <aside className="h-full w-full max-w-md overflow-y-auto bg-white p-5 shadow-xl dark:bg-gray-800">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-slate-400">T-{detail.ticket_id}</p>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">{detail.title}</h2>
              </div>
              <button type="button" onClick={closeTicket} className="text-sm font-semibold text-slate-500">
                Close
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-600 dark:text-gray-300">{detail.description || "No description."}</p>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-gray-300">
              <div>Type: {labelOf(TYPES, detail.ticket_type)}</div>
              <div>Priority: {detail.priority}</div>
              <div>Status: {detail.status.replace("_", " ")}</div>
              <div>Due: {detail.due_at ? new Date(detail.due_at).toLocaleDateString() : "—"}</div>
              <div>Opened by: {detail.opened_by_name || "—"}</div>
              <div>Assigned: {detail.assigned_to_name || "Unassigned"}</div>
              {detail.project_name && <div>Project: {detail.project_name}</div>}
              {detail.test_area && <div>Area: {detail.test_area}</div>}
            </dl>

            {canHandOff && detail.status !== "closed" && detail.status !== "cancelled" && detail.status !== "resolved" && (
              <div className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-gray-700">
                <p className="text-xs font-semibold text-slate-500">Hand off to another person</p>
                <p className="mt-0.5 text-xs text-slate-400">
                  Now with {detail.assigned_to_name || "nobody"}. The next person is notified.
                </p>
                <select
                  value={handoffTo}
                  onChange={(event) => setHandoffTo(event.target.value)}
                  className="mt-2 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                >
                  <option value="">Choose a person</option>
                  {people
                    .filter((person) => person.employee_id !== detail.assigned_to_employee_id)
                    .map((person) => (
                      <option key={person.employee_id} value={person.employee_id}>
                        {person.employee_name}
                      </option>
                    ))}
                </select>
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

            <div className="mt-4 flex flex-wrap gap-2">
              {canStart && detail.status === "open" && (
                <button type="button" disabled={saving} onClick={() => patchTicket({ status: "in_progress" })} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white">
                  Start
                </button>
              )}
              {canResolve && (detail.status === "open" || detail.status === "in_progress") && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => patchTicket({ status: "resolved", resolution_note: comment })}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Resolve
                </button>
              )}
              {canClose && detail.status === "resolved" && (
                <button type="button" disabled={saving} onClick={() => patchTicket({ status: "closed" })} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">
                  Close ticket
                </button>
              )}
              {canClose && (detail.status === "resolved" || detail.status === "closed") && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => patchTicket({ status: "open", reopen_note: comment })}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                >
                  Reopen
                </button>
              )}
              {canClose && (detail.status === "open" || detail.status === "in_progress") && (
                <button type="button" disabled={saving} onClick={() => patchTicket({ status: "cancelled" })} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-rose-700">
                  Cancel
                </button>
              )}
            </div>

            <h3 className="mt-5 text-sm font-bold">Activity</h3>
            <div className="mt-2 space-y-2">
              {(detail.activity || []).map((row) => {
                const tone =
                  row.kind === "resolution"
                    ? "bg-emerald-50 dark:bg-emerald-950/40"
                    : row.kind === "handoff"
                      ? "bg-blue-50 dark:bg-blue-950/40"
                      : row.kind === "reopen"
                        ? "bg-amber-50 dark:bg-amber-950/40"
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
            <form onSubmit={sendComment} className="mt-2 space-y-2">
              <textarea
                value={comment}
                onChange={(event) => setComment(event.target.value)}
                placeholder={
                  detail.status === "resolved" || detail.status === "closed"
                    ? "Why are you reopening this?"
                    : canResolve
                      ? "Comment, or write how you resolved it and press Resolve"
                      : "Add a comment"
                }
                rows={3}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-900 dark:text-white"
              />
              <button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white">
                Add comment
              </button>
            </form>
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
          </aside>
        </div>
      )}
    </div>
  );
}
