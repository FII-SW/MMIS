import { useEffect, useMemo, useRef, useState } from "react";
import { hasAdminAccess } from "../utils/auth";
import API from "../api";
import { useNavigate, useSearchParams } from "react-router-dom";
import AccessDenied from "../components/AccessDenied";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import { useNotifications } from "../contexts/NotificationContext";
import { apiErrorMessage } from "../utils/apiError";
import { projectRequiresTestArea } from "../utils/inventoryRules";
import { siblingFixtureAreas, soleTestAreaForProject } from "../utils/testAreas";
import { textMatchesSearch } from "../utils/searchText";

function getImageUrl(imageUrl) {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("http")) return imageUrl;
  const apiBaseUrl =
    import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api" : "http://127.0.0.1:8000");
  return `${apiBaseUrl}${imageUrl}`;
}

function QtyStrip({ from, to, added }) {
  return (
    <div className="mt-1.5 flex items-center gap-2 overflow-hidden rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs dark:border-emerald-800 dark:bg-emerald-950/40">
      <span className="font-mono text-slate-500 line-through decoration-emerald-600/50 dark:text-gray-400">
        {from}
      </span>
      <span className="text-emerald-600 dark:text-emerald-400" aria-hidden>
        →
      </span>
      <span className="animate-pulse font-bold text-emerald-700 dark:text-emerald-300">{to}</span>
      <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
        +{added}
      </span>
      <span className="ml-auto text-[10px] font-medium uppercase tracking-wide text-emerald-700/80 dark:text-emerald-300/80">
        Restocked
      </span>
    </div>
  );
}

export default function RestockItemPage() {
  const [items, setItems] = useState([]);
  const [searchInput, setSearchInput] = useState("");
  const [accessLevel, setAccessLevel] = useState(null);
  const [loading, setLoading] = useState(true);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [customOpenId, setCustomOpenId] = useState(null);
  const [customQty, setCustomQty] = useState("10");
  const [flashes, setFlashes] = useState({});
  const flashTimers = useRef({});
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { addNotification } = useNotifications();

  const project = params.get("project");
  const test_area = params.get("test_area");

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (token) {
      try {
        const payload = JSON.parse(atob(token.split(".")[1]));
        setAccessLevel(hasAdminAccess(payload.role) ? "admin" : payload.role);
      } catch (err) {
        console.error("Error decoding token:", err);
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!project) {
      setItemsLoading(false);
      return;
    }

    if (projectRequiresTestArea(project) && !test_area) {
      setItemsLoading(false);
      return;
    }

    setItemsLoading(true);
    const encodedProject = encodeURIComponent(project);
    let url = `/inventory/?project=${encodedProject}`;
    const stockAreas = siblingFixtureAreas(test_area);
    if (stockAreas.length > 1) {
      url += `&test_areas=${encodeURIComponent(stockAreas.join(","))}&include_shared=true`;
    } else if (test_area) {
      url += `&test_area=${encodeURIComponent(test_area)}`;
    }

    API.get(url)
      .then((res) => {
        setItems(res.data || []);
      })
      .catch((err) => {
        console.error("Failed to load items", err);
        setItems([]);
      })
      .finally(() => {
        setItemsLoading(false);
      });
  }, [project, test_area]);

  useEffect(() => {
    return () => {
      Object.values(flashTimers.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  const displayItems = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      textMatchesSearch(
        [item?.item_name, item?.item_part_number, item?.item_description, item?.item_id, item?.item_family],
        searchInput
      )
    );
  }, [items, searchInput]);

  const handleBack = () => {
    if (test_area && !soleTestAreaForProject(project)) {
      navigate(`/dashboard/restock/test-area?project=${encodeURIComponent(project)}`);
      return;
    }
    navigate("/dashboard/restock/project");
  };

  if (loading) {
    return (
      <PageLoadingState title="Restock — select item" onBack={() => navigate("/dashboard/restock/project")} />
    );
  }

  if (accessLevel !== "admin") {
    return <AccessDenied feature="the Restock feature" backTo="/dashboard" />;
  }

  if (!project || (projectRequiresTestArea(project) && !test_area)) {
    return (
      <div className="min-h-screen bg-transparent transition-colors">
        <Header />
        <PageHeaderWithBack title="Restock — select item" onBack={() => navigate("/dashboard/restock")} />
        <div className="px-4 py-12 text-center">
          <p className="mb-4 text-red-500 dark:text-red-400">
            {!project ? "Missing project parameter" : "Missing test area parameter"}
          </p>
        </div>
      </div>
    );
  }

  const handleSelect = (item) => {
    let url = `/dashboard/restock/item/${item.item_id}/edit?project=${encodeURIComponent(project)}`;
    if (test_area) {
      url += `&test_area=${encodeURIComponent(test_area)}`;
    }
    navigate(url);
  };

  const showFlash = (itemId, from, to, added) => {
    setFlashes((prev) => ({ ...prev, [itemId]: { from, to, added, at: Date.now() } }));
    if (flashTimers.current[itemId]) clearTimeout(flashTimers.current[itemId]);
    flashTimers.current[itemId] = setTimeout(() => {
      setFlashes((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
    }, 3200);
  };

  const quickRestock = async (item, quantity) => {
    const qty = Math.floor(Number(quantity));
    if (!Number.isInteger(qty) || qty < 1) {
      alert("Enter a whole number of at least 1.");
      return;
    }
    const from = Number(item.item_current_quantity) || 0;
    setBusyId(item.item_id);
    try {
      const res = await API.post("/inventory/restock", {
        item_id: item.item_id,
        quantity: qty,
        remarks: "Quick restock from list",
      });
      const to = res.data?.new_quantity ?? from + qty;
      setItems((prev) =>
        prev.map((row) =>
          row.item_id === item.item_id ? { ...row, item_current_quantity: to } : row
        )
      );
      showFlash(item.item_id, from, to, qty);
      addNotification(`Restocked +${qty} × ${item.item_name} (${from} → ${to}).`);
      setCustomOpenId(null);
    } catch (err) {
      alert(apiErrorMessage(err, "Could not restock."));
    } finally {
      setBusyId(null);
    }
  };

  const renderRow = (item) => {
    const flash = flashes[item.item_id];
    const busy = busyId === item.item_id;
    const customOpen = customOpenId === item.item_id;
    const low =
      item.item_min_count != null &&
      Number(item.item_current_quantity) <= Number(item.item_min_count);

    return (
      <div
        key={item.item_id}
        className={`border-b border-gray-100 p-3 last:border-b-0 dark:border-gray-600 ${
          flash ? "bg-emerald-50/70 dark:bg-emerald-950/20" : ""
        }`}
      >
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => handleSelect(item)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left hover:bg-blue-50/80 dark:hover:bg-gray-600/50"
          >
            {getImageUrl(item.item_image_url) ? (
              <img
                src={getImageUrl(item.item_image_url)}
                alt=""
                className="h-14 w-14 flex-shrink-0 rounded border border-gray-200 object-cover dark:border-gray-600"
                onError={(e) => {
                  e.target.style.display = "none";
                }}
              />
            ) : (
              <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded border border-gray-200 bg-gray-100 text-[10px] text-gray-400 dark:border-gray-600 dark:bg-gray-600 dark:text-gray-500">
                No img
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-gray-900 dark:text-gray-100">
                {item.item_name}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-600 dark:text-gray-400">
                <span>
                  Qty{" "}
                  <strong
                    className={
                      low
                        ? "text-amber-700 dark:text-amber-300"
                        : "text-gray-800 dark:text-gray-200"
                    }
                  >
                    {item.item_current_quantity}
                  </strong>
                  {item.item_unit ? ` ${item.item_unit}` : ""}
                </span>
                <span className="hidden sm:inline">|</span>
                <span>Part {item.item_part_number || "—"}</span>
                {item.test_area && item.test_area !== test_area && (
                  <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
                    Stock in {item.test_area}
                  </span>
                )}
                {item.item_min_count != null && (
                  <>
                    <span className="hidden sm:inline">|</span>
                    <span>Min {item.item_min_count}</span>
                  </>
                )}
              </div>
            </div>
          </button>

          <div className="flex flex-shrink-0 flex-col items-end gap-1">
            <div className="flex flex-wrap justify-end gap-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => quickRestock(item, 1)}
                className="rounded-md bg-emerald-600 px-2 py-1 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                +1
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => quickRestock(item, 5)}
                className="rounded-md border border-emerald-300 px-2 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-700 dark:text-emerald-200 dark:hover:bg-gray-700"
              >
                +5
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setCustomOpenId(customOpen ? null : item.item_id);
                  setCustomQty("10");
                }}
                className="rounded-md border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                Custom
              </button>
              <button
                type="button"
                onClick={() => handleSelect(item)}
                className="rounded-md px-2 py-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                Edit
              </button>
            </div>
            {customOpen && (
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={1}
                  value={customQty}
                  onChange={(e) => setCustomQty(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      quickRestock(item, customQty);
                    }
                  }}
                  className="h-7 w-16 rounded-md border border-slate-200 bg-white px-1.5 text-center text-xs dark:border-gray-600 dark:bg-gray-900 dark:text-white"
                  autoFocus
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => quickRestock(item, customQty)}
                  className="h-7 rounded-md bg-emerald-600 px-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  Add
                </button>
              </div>
            )}
          </div>
        </div>
        {flash && <QtyStrip from={flash.from} to={flash.to} added={flash.added} />}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-col bg-transparent transition-colors">
      <Header />

      <PageHeaderWithBack title="Restock — select item" onBack={handleBack} />

      <p className="mt-4 px-4 text-center text-base font-semibold text-gray-700 dark:text-gray-300 sm:text-lg">
        Project: <span className="text-blue-600 dark:text-blue-400">{project}</span>
        {test_area && (
          <>
            {" "}
            — Test Area: <span className="text-blue-600 dark:text-blue-400">{test_area}</span>
          </>
        )}
      </p>
      <p className="mt-1 px-4 text-center text-xs text-slate-500 dark:text-gray-400">
        Quick dial <strong>+1 / +5 / Custom</strong> restocks on the spot. Edit opens full details.
      </p>

      <div className="mx-auto mt-2 flex w-full max-w-4xl flex-1 min-h-0 flex-col rounded-lg p-4 pt-2 sm:p-6">
        <input
          type="search"
          className="w-full rounded-lg border-2 border-gray-300 bg-white p-3 shadow-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-800 dark:text-white"
          placeholder="Search"
          aria-label="Search box"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          autoComplete="off"
        />

        {itemsLoading ? (
          <div className="mt-8 text-center text-gray-500 dark:text-gray-400">Loading items…</div>
        ) : items.length === 0 ? (
          <div className="mt-8 rounded-lg border border-gray-200 bg-white/80 p-6 text-center text-gray-500 dark:border-gray-600 dark:bg-gray-800/80 dark:text-gray-400">
            No items found for this project{test_area ? " and test area" : ""}.
          </div>
        ) : (
          <div className="mt-5 flex min-h-0 flex-1 flex-col">
            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
              <span className="text-sm text-gray-600 dark:text-gray-400">
                Showing{" "}
                <strong className="text-gray-800 dark:text-gray-200">{displayItems.length}</strong>
                {searchInput.trim() ? <> of {items.length} items</> : ` item${items.length !== 1 ? "s" : ""}`}
              </span>
              {searchInput.trim() && displayItems.length === 0 && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                >
                  Clear search
                </button>
              )}
            </div>
            <div className="flex max-h-[min(70vh,560px)] min-h-0 flex-col overflow-hidden rounded-lg border-2 border-gray-200 bg-white shadow-md dark:border-gray-600 dark:bg-gray-800">
              {displayItems.length === 0 ? (
                <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                  No items match &quot;{searchInput.trim()}&quot;. Clear search to see all items.
                </div>
              ) : (
                <div className="overflow-y-auto overscroll-contain">
                  {displayItems.map((item) => renderRow(item))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
