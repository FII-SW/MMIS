import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import API from "../api";
import { useNavigate, useLocation } from "react-router-dom";
import { smartBack } from "../utils/navigation";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import { useNotifications } from "../contexts/NotificationContext";
import { apiErrorMessage } from "../utils/apiError";
import { decodeToken } from "../utils/auth";

function getImageUrl(imageUrl) {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("http")) return imageUrl;
  const apiBaseUrl =
    import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api" : "http://127.0.0.1:8000");
  return `${apiBaseUrl}${imageUrl}`;
}

function remainingOf(tx) {
  if (tx.remaining_quantity !== undefined && tx.remaining_quantity !== null) {
    return Number(tx.remaining_quantity);
  }
  return Number(tx.quantity_used) || 0;
}

function daysOut(createdAt) {
  if (!createdAt) return 0;
  const start = new Date(createdAt);
  if (Number.isNaN(start.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - start.getTime()) / 86400000));
}

export default function ReturnPage() {
  const [transactions, setTransactions] = useState([]);
  const [employeeId, setEmployeeId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [partialQty, setPartialQty] = useState("");
  const [partialRemarks, setPartialRemarks] = useState("");
  const [partialError, setPartialError] = useState("");
  const [toast, setToast] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const { addNotification } = useNotifications();
  const swipeRef = useRef({ id: null, x: 0 });

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    const payload = decodeToken(token);
    if (payload?.employee_id) {
      setEmployeeId(payload.employee_id);
    }
  }, []);

  const fetchTransactions = useCallback(() => {
    if (!employeeId) return;
    setLoading(true);
    API.get(`/transactions/user/${employeeId}`)
      .then((res) => {
        const rows = Array.isArray(res.data) ? res.data : [];
        setTransactions(rows.filter((tx) => remainingOf(tx) > 0));
      })
      .catch((err) => {
        console.error("Error fetching transactions:", err);
        setTransactions([]);
      })
      .finally(() => setLoading(false));
  }, [employeeId]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions, location.pathname]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const openLoans = useMemo(
    () => [...transactions].sort((a, b) => daysOut(b.created_at) - daysOut(a.created_at)),
    [transactions]
  );

  const submitReturn = async (tx, quantity, remarks = "") => {
    if (!employeeId) {
      alert("Session expired. Please log in again.");
      return;
    }
    const max = remainingOf(tx);
    const qty = Math.floor(Number(quantity));
    if (!Number.isInteger(qty) || qty < 1) {
      setPartialError("Enter a whole number of at least 1.");
      return;
    }
    if (qty > max) {
      setPartialError(`Cannot return more than ${max}.`);
      return;
    }

    setBusyId(tx.transaction_id);
    setPartialError("");
    try {
      await API.post(`/transactions/return?request_transaction_id=${tx.transaction_id}`, {
        item_id: tx.item_id,
        employee_id: employeeId,
        fixture_id: tx.fixture_id,
        quantity_used: qty,
        remarks: remarks.trim() || null,
        transaction_type: "return",
        test_area: tx.test_area,
        project_name: tx.project_name,
      });

      addNotification(
        `Return recorded: ${qty} × ${tx.item_name || "item"} → ${tx.project_name || "inventory"}.`
      );
      setToast(qty >= max ? "Fully returned" : `Returned ${qty} of ${max}`);
      setExpandedId(null);
      setPartialQty("");
      setPartialRemarks("");

      const left = max - qty;
      if (left <= 0) {
        setTransactions((prev) => prev.filter((row) => row.transaction_id !== tx.transaction_id));
      } else {
        setTransactions((prev) =>
          prev.map((row) =>
            row.transaction_id === tx.transaction_id
              ? { ...row, remaining_quantity: left }
              : row
          )
        );
      }
    } catch (err) {
      alert(apiErrorMessage(err, "Return failed"));
    } finally {
      setBusyId(null);
    }
  };

  const openPartial = (tx) => {
    const max = remainingOf(tx);
    setExpandedId(tx.transaction_id);
    setPartialQty(String(Math.min(1, max)));
    setPartialRemarks("");
    setPartialError("");
  };

  const onTouchStart = (tx, e) => {
    const touch = e.changedTouches?.[0];
    if (!touch) return;
    swipeRef.current = { id: tx.transaction_id, x: touch.clientX };
  };

  const onTouchEnd = (tx, e) => {
    const touch = e.changedTouches?.[0];
    if (!touch || swipeRef.current.id !== tx.transaction_id) return;
    const dx = touch.clientX - swipeRef.current.x;
    swipeRef.current = { id: null, x: 0 };
    // Swipe right ≈ quick full return (floor-friendly)
    if (dx > 80 && busyId !== tx.transaction_id) {
      submitReturn(tx, remainingOf(tx));
    }
  };

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />

      <PageHeaderWithBack title="Return" onBack={() => smartBack(navigate, location)} />

      <div className="mx-auto max-w-xl px-4 pb-10">
        <div className="mb-4">
          <h2 className="text-xl font-semibold text-gray-800 dark:text-gray-200">Open loans</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-gray-400">
            Tap <strong>Return all</strong> for a full return, or <strong>Partial</strong> for a qty.
            On touch, swipe right for Return all.
          </p>
        </div>

        {toast && (
          <div className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
            {toast}
          </div>
        )}

        {loading ? (
          <p className="py-10 text-center text-gray-500 dark:text-gray-400">Loading…</p>
        ) : openLoans.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center dark:border-gray-600">
            <p className="text-gray-500 dark:text-gray-400">You have no active items to return.</p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {openLoans.map((tx) => {
              const remaining = remainingOf(tx);
              const busy = busyId === tx.transaction_id;
              const expanded = expandedId === tx.transaction_id;
              const age = daysOut(tx.created_at);
              const aging =
                age >= 14
                  ? "border-amber-300 dark:border-amber-700"
                  : "border-slate-200 dark:border-gray-700";

              return (
                <li
                  key={tx.transaction_id}
                  onTouchStart={(e) => onTouchStart(tx, e)}
                  onTouchEnd={(e) => onTouchEnd(tx, e)}
                  className={`overflow-hidden rounded-xl border bg-white shadow-sm dark:bg-gray-800 ${aging}`}
                >
                  <div className="flex items-center gap-3 p-3">
                    {getImageUrl(tx.item_image_url) ? (
                      <img
                        src={getImageUrl(tx.item_image_url)}
                        alt=""
                        className="h-16 w-16 flex-shrink-0 rounded-lg border object-cover dark:border-gray-600"
                        onError={(e) => {
                          e.target.style.display = "none";
                        }}
                      />
                    ) : (
                      <div className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-lg border bg-gray-100 text-[10px] text-gray-400 dark:border-gray-600 dark:bg-gray-700">
                        No Image
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold text-gray-900 dark:text-gray-100">
                        {tx.item_name || `Item #${tx.item_id}`}
                      </p>
                      <p className="text-sm text-gray-600 dark:text-gray-300">
                        Return <strong>{remaining}</strong>
                        {remaining !== tx.quantity_used ? (
                          <span className="text-gray-400"> of {tx.quantity_used}</span>
                        ) : null}
                        {tx.fixture_name ? (
                          <span className="text-gray-400"> · {tx.fixture_name}</span>
                        ) : null}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {tx.created_at?.substring?.(0, 10) || "—"}
                        {age > 0 ? ` · ${age}d out` : ""}
                        {tx.project_name ? ` · ${tx.project_name}` : ""}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-slate-100 px-3 py-2 dark:border-gray-700">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => submitReturn(tx, remaining)}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      {busy && !expanded ? "Returning…" : `Return all (${remaining})`}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => (expanded ? setExpandedId(null) : openPartial(tx))}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                    >
                      {expanded ? "Hide partial" : "Partial"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => navigate(`/dashboard/return/item/${tx.transaction_id}`)}
                      className="ml-auto rounded-lg px-2 py-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Details
                    </button>
                  </div>

                  {expanded && (
                    <div className="space-y-2 border-t border-slate-100 bg-slate-50/80 px-3 py-3 dark:border-gray-700 dark:bg-gray-900/40">
                      <div className="grid grid-cols-2 gap-2">
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-gray-300">
                            Qty (max {remaining})
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={remaining}
                            value={partialQty}
                            disabled={busy}
                            onChange={(e) => {
                              setPartialQty(e.target.value);
                              setPartialError("");
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-gray-300">
                            Remarks
                          </span>
                          <input
                            type="text"
                            value={partialRemarks}
                            disabled={busy}
                            onChange={(e) => setPartialRemarks(e.target.value)}
                            placeholder="Optional"
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                          />
                        </label>
                      </div>
                      {partialError && (
                        <p className="text-xs text-red-600 dark:text-red-300">{partialError}</p>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => submitReturn(tx, partialQty, partialRemarks)}
                        className="w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {busy ? "Returning…" : "Submit partial return"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
