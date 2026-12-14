import { useEffect, useId, useMemo, useState } from "react";
import API from "../api";
import { cleanFamily, compareFamily } from "../utils/family";

const INPUT =
  "w-full rounded border p-2 transition-colors dark:border-gray-600 dark:bg-gray-700 dark:text-white";

/**
 * Item family input: suggests existing families (from every project), warns about near-duplicates
 * ("fan black" vs "Black fan") and shows the other part numbers already in the chosen family.
 */
export default function FamilyField({ value, onChange, name = "item_family", readOnly = false, currentItemId = null }) {
  const listId = useId();
  const [families, setFamilies] = useState([]);
  const [siblings, setSiblings] = useState([]);

  useEffect(() => {
    let cancelled = false;
    API.get("/inventory/families")
      .then((res) => !cancelled && setFamilies(res.data?.families || []))
      .catch(() => !cancelled && setFamilies([]));
    return () => {
      cancelled = true;
    };
  }, []);

  const match = useMemo(() => compareFamily(value, families), [value, families]);
  const resolvedName = match && (match.kind === "exact" || match.kind === "case") ? match.name : "";

  // Other part numbers already in this family
  useEffect(() => {
    if (!resolvedName) {
      setSiblings([]);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      API.get("/inventory/", { params: { family: resolvedName } })
        .then((res) => {
          if (cancelled) return;
          const rows = (Array.isArray(res.data) ? res.data : []).filter((item) => item.item_id !== currentItemId);
          setSiblings(rows);
        })
        .catch(() => !cancelled && setSiblings([]));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [resolvedName, currentItemId]);

  const apply = (next) => onChange({ target: { name, value: next } });

  return (
    <div>
      <input
        type="text"
        name={name}
        list={listId}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        placeholder="e.g. Black fan — groups related part numbers"
        autoComplete="off"
        className={`${INPUT} ${readOnly ? "bg-gray-100" : "bg-white"}`}
      />
      <datalist id={listId}>
        {families.map((family) => (
          <option key={family} value={family} />
        ))}
      </datalist>

      {!readOnly && match?.kind === "similar" && (
        <p className="mt-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
          A similar family already exists: <strong>{match.name}</strong>.{" "}
          <button type="button" className="font-semibold underline" onClick={() => apply(match.name)}>
            Use “{match.name}”
          </button>{" "}
          to keep part numbers together.
        </p>
      )}
      {!readOnly && match?.kind === "case" && (
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">
          Will be saved as the existing family <strong>{match.name}</strong>.
        </p>
      )}
      {!readOnly && match?.kind === "new" && cleanFamily(value) && (
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">New family — it will be created when you save.</p>
      )}
      {!match && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Pick a family so slightly different names still group together. Leave empty if it doesn’t belong to one.
        </p>
      )}

      {siblings.length > 0 && (
        <div className="mt-2 rounded border border-slate-200 bg-slate-50 p-2 text-xs dark:border-gray-600 dark:bg-gray-800/60">
          <p className="mb-1 font-semibold text-slate-700 dark:text-slate-200">
            Other part numbers in “{resolvedName}” ({siblings.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {siblings.slice(0, 12).map((item) => (
              <span
                key={item.item_id}
                title={`${item.item_name} · ${item.project_name}`}
                className="rounded-full bg-white px-2 py-0.5 font-mono text-[11px] text-slate-700 shadow-sm dark:bg-gray-700 dark:text-slate-200"
              >
                {item.item_part_number || "no PN"}
              </span>
            ))}
            {siblings.length > 12 && <span className="text-slate-500">+{siblings.length - 12} more</span>}
          </div>
        </div>
      )}
    </div>
  );
}
