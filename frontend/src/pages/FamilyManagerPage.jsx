import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import API from "../api";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import { apiErrorMessage } from "../utils/apiError";
import { cleanFamily } from "../utils/family";
import { navigateFrom, smartBack } from "../utils/navigation";
import { textMatchesSearch } from "../utils/searchText";

const FIELD =
  "w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200 dark:border-gray-600 dark:bg-gray-900 dark:text-white";
const CARD = "rounded-xl border bg-white p-4 shadow-sm dark:border-gray-700 dark:bg-gray-800";

function DuplicateGroup({ names, counts, busy, onMerge }) {
  // Default target = the spelling used by most items
  const [target, setTarget] = useState(() => [...names].sort((a, b) => (counts[b] || 0) - (counts[a] || 0))[0]);
  return (
    <li className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-900/10">
      <p className="mb-2 text-sm font-semibold text-amber-900 dark:text-amber-200">These look like the same family — keep which spelling?</p>
      <div className="flex flex-wrap gap-2">
        {names.map((name) => (
          <label
            key={name}
            className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${
              target === name ? "border-blue-500 bg-white ring-2 ring-blue-200 dark:bg-gray-800" : "border-gray-300 bg-white/70 dark:border-gray-600 dark:bg-gray-800/60"
            }`}
          >
            <input type="radio" name={`dup-${names.join("|")}`} checked={target === name} onChange={() => setTarget(name)} />
            <span className="font-medium text-gray-900 dark:text-gray-100">{name}</span>
            <span className="text-xs text-gray-500">{counts[name] || 0} item(s)</span>
          </label>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={() => onMerge(names.filter((n) => n !== target), target)}
          className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Merging…" : `Merge into “${target}”`}
        </button>
      </div>
    </li>
  );
}

export default function FamilyManagerPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null); // family name being renamed
  const [draft, setDraft] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await API.get("/inventory/families/summary");
      setData(res.data);
      setError("");
    } catch (err) {
      setError(apiErrorMessage(err, "Could not load families."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => Object.fromEntries((data?.families || []).map((f) => [f.name, f.item_count])), [data]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.families || []).filter(
      (f) => !q || textMatchesSearch([f.name, ...(f.part_numbers || [])], search)
    );
  }, [data, search]);

  const rename = async (from, to) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const res = await API.post("/inventory/families/rename", { from, to });
      setMessage(`Moved ${res.data.items_updated} item(s) from “${res.data.from}” to “${res.data.to}”.`);
      setEditing(null);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not rename the family."));
    } finally {
      setBusy(false);
    }
  };

  const merge = async (sources, target) => {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      let moved = 0;
      for (const source of sources) {
        const res = await API.post("/inventory/families/rename", { from: source, to: target });
        moved += res.data.items_updated;
      }
      setMessage(`Merged ${sources.length + 1} spellings into “${target}” (${moved} item(s) moved).`);
      await load();
    } catch (err) {
      setError(apiErrorMessage(err, "Could not merge the families."));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const back = () => smartBack(navigate, location, "/dashboard/stock");
  if (loading) return <PageLoadingState title="Item families" onBack={back} message="Loading families…" />;

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />
      <PageHeaderWithBack title="Item families" onBack={back} />

      <div className="mx-auto max-w-4xl space-y-4 px-4 pb-8 sm:px-6">
        <p className="text-center text-sm text-gray-600 dark:text-gray-400">
          A family groups part numbers (e.g. “Black fan”). Rename it here and every item in it follows — across all projects.
        </p>

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-900/20 dark:text-red-300">
            <span>{error}</span>
            <button type="button" onClick={load} className="font-semibold underline">Try again</button>
          </div>
        )}
        {message && <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-200">{message}</p>}

        {data?.duplicate_groups?.length > 0 && (
          <section className={CARD}>
            <h2 className="mb-2 text-base font-bold text-gray-900 dark:text-gray-100">Possible duplicates ({data.duplicate_groups.length})</h2>
            <ul className="space-y-3">
              {data.duplicate_groups.map((group) => (
                <DuplicateGroup key={group.join("|")} names={group} counts={counts} busy={busy} onMerge={merge} />
              ))}
            </ul>
          </section>
        )}

        <section className={CARD}>
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-bold text-gray-900 dark:text-gray-100">
              All families ({data?.families?.length || 0})
              {data?.unassigned_items > 0 && <span className="ml-2 text-xs font-normal text-gray-500">{data.unassigned_items} item(s) have no family</span>}
            </h2>
            <input className={`${FIELD} sm:max-w-xs`} placeholder="Search family or part number" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>

          {(data?.families || []).length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-gray-500 dark:border-gray-600 dark:text-gray-400">
              No families yet. Add one when you create or edit an item, or upload a CSV with a Family column on the Current Stock page.
            </div>
          ) : visible.length === 0 ? (
            <p className="p-4 text-center text-sm text-gray-500 dark:text-gray-400">No families match “{search}”.</p>
          ) : (
            <ul className="divide-y dark:divide-gray-700">
              {visible.map((family) => (
                <li key={family.name} className="py-3">
                  {editing === family.name ? (
                    <form
                      className="flex flex-col gap-2 sm:flex-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (cleanFamily(draft) && cleanFamily(draft) !== family.name) rename(family.name, draft);
                        else setEditing(null);
                      }}
                    >
                      <input autoFocus className={FIELD} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={`New name for ${family.name}`} />
                      <div className="flex gap-2">
                        <button type="submit" disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">Save</button>
                        <button type="button" onClick={() => setEditing(null)} className="rounded-lg border px-4 py-2 text-sm dark:border-gray-600 dark:text-gray-200">Cancel</button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-gray-100">
                          {family.name} <span className="ml-1 text-xs font-normal text-gray-500">{family.item_count} part number(s)</span>
                        </p>
                        <p className="mt-0.5 break-words text-xs text-gray-500 dark:text-gray-400">
                          {family.projects.join(" · ") || "—"}
                        </p>
                        {family.part_numbers.length > 0 && (
                          <p className="mt-1 break-words font-mono text-[11px] text-gray-600 dark:text-gray-300">{family.part_numbers.join(" · ")}{family.item_count > family.part_numbers.length ? " …" : ""}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button type="button" onClick={() => navigateFrom(navigate, location, `/dashboard/stock?family=${encodeURIComponent(family.name)}`)} className="rounded-md border border-gray-300 px-3 py-1 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-200">View items</button>
                        <button type="button" onClick={() => { setEditing(family.name); setDraft(family.name); }} className="rounded-md border border-blue-300 px-3 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300">Rename / merge</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        <p className="text-center text-xs text-gray-500 dark:text-gray-400">Tip: to merge two families, rename one to exactly the other’s name.</p>
      </div>
    </div>
  );
}
