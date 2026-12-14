// src/pages/RequestPage.jsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import API from "../api";
import { useNavigate, useSearchParams } from "react-router-dom";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import RequestTray from "../components/request/RequestTray";
import { useNotifications } from "../contexts/NotificationContext";
import { apiErrorMessage } from "../utils/apiError";
import { fixtureLabelForProject, projectRequiresFixture, projectRequiresTestArea } from "../utils/inventoryRules";
import { isIcProgrammingProject } from "../utils/icProgramming";
import { soleTestAreaForProject, usesProjectFixtures } from "../utils/testAreas";

function trayStorageKey(project, testArea) {
  return `mmis:request-tray:${project || ""}|${testArea || ""}`;
}

function loadTray(project, testArea) {
  try {
    const raw = sessionStorage.getItem(trayStorageKey(project, testArea));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTray(project, testArea, lines) {
  const key = trayStorageKey(project, testArea);
  if (!lines.length) {
    sessionStorage.removeItem(key);
    return;
  }
  sessionStorage.setItem(key, JSON.stringify(lines));
}

function getImageUrl(imageUrl) {
  if (!imageUrl) return null;
  if (imageUrl.startsWith("http")) return imageUrl;
  const apiBaseUrl =
    import.meta.env.VITE_API_URL || (import.meta.env.PROD ? "/api" : "http://127.0.0.1:8000");
  return `${apiBaseUrl}${imageUrl}`;
}

export default function RequestPage() {
  const [items, setItems] = useState([]);
  const [searchInput, setSearchInput] = useState("");
  const [tray, setTray] = useState([]);
  const [fixtureId, setFixtureId] = useState("");
  const [fixtures, setFixtures] = useState([]);
  const [remarks, setRemarks] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [trayError, setTrayError] = useState("");
  const [trayPulse, setTrayPulse] = useState(false);
  const [justAddedId, setJustAddedId] = useState(null);
  const pulseTimer = useRef(null);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { addNotification } = useNotifications();

  const project = params.get("project");
  const test_area = params.get("test_area");
  const presetFixtureId = params.get("fixture_id");
  const fromMaintenance = params.get("from") === "maintenance";

  const requiresFixture = projectRequiresFixture(project);
  const equipmentLabel = fixtureLabelForProject(project);
  const isIcProgramming = isIcProgrammingProject(project);
  const projectWideFixtures = usesProjectFixtures(test_area);

  useEffect(() => {
    setTray(loadTray(project, test_area));
    setFixtureId(presetFixtureId || "");
    setRemarks("");
    setTrayError("");
  }, [project, test_area, presetFixtureId]);

  useEffect(() => {
    saveTray(project, test_area, tray);
  }, [project, test_area, tray]);

  useEffect(() => {
    if (!project) {
      setItems([]);
      return;
    }
    if (projectRequiresTestArea(project) && !test_area) {
      setItems([]);
      return;
    }

    const encodedProject = encodeURIComponent(project);
    let url = `/inventory/?project=${encodedProject}`;
    if (test_area) {
      url += `&test_area=${encodeURIComponent(test_area)}`;
    }

    API.get(url)
      .then((res) => {
        const data = Array.isArray(res.data) ? res.data : [];
        setItems(data);
      })
      .catch((err) => {
        console.error("Failed to load items", err);
        setItems([]);
      });
  }, [project, test_area]);

  useEffect(() => {
    if (!requiresFixture || !project) {
      setFixtures([]);
      return;
    }
    const fixtureArea = isIcProgramming || projectWideFixtures ? "" : test_area || "";
    API.get("/fixtures/filter", { params: { project: project || "", test_area: fixtureArea } })
      .then((res) => setFixtures(res.data || []))
      .catch(() => setFixtures([]));
  }, [project, test_area, requiresFixture, projectWideFixtures, isIcProgramming]);

  const [familyFilter, setFamilyFilter] = useState("");
  const itemFamilies = useMemo(
    () => [...new Set(items.map((item) => item.item_family).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [items]
  );
  useEffect(() => {
    setFamilyFilter("");
  }, [project, test_area]);

  const displayItems = useMemo(() => {
    const q = searchInput.trim().toLowerCase();
    return items.filter((item) => {
      if (familyFilter && item.item_family !== familyFilter) return false;
      if (!q) return true;
      const name = item?.item_name?.toLowerCase() || "";
      const part = (item?.item_part_number || "").toLowerCase();
      const family = (item?.item_family || "").toLowerCase();
      return name.includes(q) || part.includes(q) || family.includes(q);
    });
  }, [items, searchInput, familyFilter]);

  const trayQtyById = useMemo(() => {
    const map = new Map();
    tray.forEach((line) => map.set(line.item_id, line.qty));
    return map;
  }, [tray]);

  const handleBack = () => {
    if (fromMaintenance && presetFixtureId) {
      const query = new URLSearchParams();
      if (project) query.set("project", project);
      if (test_area) query.set("test_area", test_area);
      navigate(`/dashboard/maintenance/fixture/${presetFixtureId}?${query.toString()}`);
      return;
    }
    if (test_area && !soleTestAreaForProject(project)) {
      navigate(`/dashboard/request/test-area?project=${encodeURIComponent(project)}`);
      return;
    }
    navigate("/dashboard/request");
  };

  const handleSelect = (item) => {
    let url = `/dashboard/request/item/${item.item_id}?project=${encodeURIComponent(project)}`;
    if (test_area) url += `&test_area=${encodeURIComponent(test_area)}`;
    if (presetFixtureId) url += `&fixture_id=${encodeURIComponent(presetFixtureId)}`;
    if (fromMaintenance) url += "&from=maintenance";
    navigate(url);
  };

  const addToTray = useCallback((item, addQty = 1) => {
    const available = Number(item.item_current_quantity) || 0;
    if (available < 1) return;
    setTray((prev) => {
      const existing = prev.find((line) => line.item_id === item.item_id);
      if (existing) {
        const nextQty = Math.min(available, existing.qty + addQty);
        return prev.map((line) =>
          line.item_id === item.item_id ? { ...line, qty: nextQty, available } : line
        );
      }
      return [
        ...prev,
        {
          item_id: item.item_id,
          item_name: item.item_name,
          unit: item.item_unit || "",
          available,
          qty: Math.min(available, Math.max(1, addQty)),
        },
      ];
    });
    setTrayError("");
    setJustAddedId(item.item_id);
    setTrayPulse(true);
    if (pulseTimer.current) window.clearTimeout(pulseTimer.current);
    pulseTimer.current = window.setTimeout(() => {
      setTrayPulse(false);
      setJustAddedId(null);
    }, 900);
  }, []);

  const changeTrayQty = (itemId, qty) => {
    setTray((prev) =>
      prev.map((line) => {
        if (line.item_id !== itemId) return line;
        const next = Math.max(1, Math.min(line.available, Math.floor(Number(qty) || 1)));
        return { ...line, qty: next };
      })
    );
  };

  const removeFromTray = (itemId) => {
    setTray((prev) => prev.filter((line) => line.item_id !== itemId));
  };

  const clearTray = () => {
    setTray([]);
    setRemarks("");
    setTrayError("");
    if (!presetFixtureId) setFixtureId("");
  };

  const submitTray = async () => {
    if (!tray.length) return;
    if (requiresFixture && !fixtureId) {
      setTrayError(`Select a ${equipmentLabel.toLowerCase()} before submitting.`);
      return;
    }
    setSubmitting(true);
    setTrayError("");
    try {
      const token = localStorage.getItem("token");
      const payload = JSON.parse(atob(token.split(".")[1]));
      const employee_id = payload.employee_id;
      let ok = 0;
      const failures = [];

      for (const line of tray) {
        try {
          await API.post("/inventory/request", {
            employee_id,
            item_id: line.item_id,
            quantity: line.qty,
            fixture_id: requiresFixture ? Number(fixtureId) : null,
            remarks: remarks.trim() || null,
            test_area: test_area || null,
            project_name: project,
            transaction_type: "Request",
          });
          ok += 1;
        } catch (err) {
          failures.push(`${line.item_name}: ${apiErrorMessage(err, "failed")}`);
        }
      }

      if (ok > 0) {
        addNotification(
          `Tray submitted: ${ok} item${ok === 1 ? "" : "s"} requested${
            failures.length ? ` (${failures.length} failed)` : ""
          }.`
        );
      }

      if (failures.length) {
        setTrayError(failures.join(" · "));
        // Drop successful lines; keep failures by reloading stock and filtering
        const res = await API.get(`/inventory/?project=${encodeURIComponent(project)}${
          test_area ? `&test_area=${encodeURIComponent(test_area)}` : ""
        }`);
        const fresh = Array.isArray(res.data) ? res.data : [];
        setItems(fresh);
        const failedNames = new Set(
          failures.map((f) => f.split(":")[0])
        );
        setTray((prev) =>
          prev
            .filter((line) => failedNames.has(line.item_name))
            .map((line) => {
              const item = fresh.find((i) => i.item_id === line.item_id);
              return item
                ? { ...line, available: item.item_current_quantity || 0 }
                : line;
            })
        );
      } else {
        clearTray();
        if (fromMaintenance && presetFixtureId) {
          const query = new URLSearchParams();
          if (project) query.set("project", project);
          if (test_area) query.set("test_area", test_area);
          query.set("tab", "spare-parts");
          navigate(`/dashboard/maintenance/fixture/${presetFixtureId}?${query.toString()}`);
        } else {
          navigate("/dashboard");
        }
      }
    } catch (err) {
      setTrayError(apiErrorMessage(err, "Could not submit tray."));
    } finally {
      setSubmitting(false);
    }
  };

  const renderItemRow = (item) => {
    const available = Number(item.item_current_quantity) || 0;
    const inTray = trayQtyById.get(item.item_id) || 0;
    const oos = available < 1;
    const justAdded = justAddedId === item.item_id;

    return (
      <div
        key={item.item_id}
        className={`flex items-center gap-3 border-b p-3 text-left last:border-b-0 dark:border-gray-600 ${
          inTray
            ? "bg-emerald-50/50 dark:bg-emerald-950/15"
            : justAdded
              ? "bg-emerald-50 dark:bg-emerald-950/25"
              : ""
        }`}
      >
        <button
          type="button"
          onClick={() => handleSelect(item)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left hover:bg-blue-50/70 dark:hover:bg-gray-600/50"
          title="Open full request form"
        >
          {getImageUrl(item.item_image_url) ? (
            <img
              src={getImageUrl(item.item_image_url)}
              alt=""
              className="h-14 w-14 flex-shrink-0 rounded-lg border object-cover dark:border-gray-600"
              onError={(e) => {
                e.target.style.display = "none";
              }}
            />
          ) : (
            <div className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-lg border bg-gray-100 text-[10px] text-gray-400 dark:border-gray-600 dark:bg-gray-600 dark:text-gray-500">
              No img
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-gray-800 dark:text-gray-200">{item.item_name}</span>
              {inTray > 0 && (
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                  In tray ×{inTray}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              Stock <strong className={oos ? "text-red-600" : "text-gray-800 dark:text-gray-200"}>{available}</strong>
              {item.item_unit ? ` ${item.item_unit}` : ""}
              {" · "}Part {item.item_part_number || "—"}
              {item.item_family && (
                <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-200">
                  {item.item_family}
                </span>
              )}
            </div>
          </div>
        </button>

        <div className="flex flex-shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {inTray > 0 ? (
            <>
              <button
                type="button"
                disabled={submitting || inTray <= 1}
                onClick={() => changeTrayQty(item.item_id, inTray - 1)}
                className="h-9 w-9 rounded-lg border border-slate-200 bg-white text-lg font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                aria-label="Decrease qty"
              >
                −
              </button>
              <span className="min-w-[1.75rem] text-center text-sm font-bold text-slate-900 dark:text-white">
                {inTray}
              </span>
              <button
                type="button"
                disabled={submitting || inTray >= available}
                onClick={() => addToTray(item, 1)}
                className="h-9 w-9 rounded-lg border border-slate-200 bg-white text-lg font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                aria-label="Increase qty"
              >
                +
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => removeFromTray(item.item_id)}
                className="ml-0.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                Remove
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={oos || submitting}
                onClick={() => addToTray(item, 1)}
                className="h-9 rounded-lg bg-emerald-600 px-3 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-40"
              >
                Add
              </button>
              <button
                type="button"
                disabled={oos || available < 5 || submitting}
                onClick={() => addToTray(item, 5)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300"
                title="Add 5"
              >
                +5
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-col bg-transparent transition-colors">
      <Header />

      <PageHeaderWithBack title="Search Inventory" onBack={handleBack} />

      <p className="mt-4 px-4 text-center text-lg font-semibold text-gray-700 dark:text-gray-300">
        Project: <span className="text-blue-600 dark:text-blue-400">{project}</span>
        {test_area && (
          <>
            {" "}
            — Test Area: <span className="text-blue-600 dark:text-blue-400">{test_area}</span>
          </>
        )}
      </p>
      <p className="mt-1 px-4 text-center text-xs text-slate-500 dark:text-gray-400">
        Tap <strong>Add</strong> to put items in the tray. Adjust qty on the row, then Submit.
        Tap the item name for the full form.
      </p>

      <div
        className={`mx-auto mt-2 flex w-full max-w-4xl flex-1 min-h-0 flex-col rounded-lg p-4 pt-2 sm:p-6 ${
          tray.length ? "pb-24" : ""
        }`}
      >
        <input
          type="search"
          className="w-full rounded-lg border-2 border-gray-300 bg-white p-3 shadow-sm transition-all dark:border-gray-600 dark:bg-gray-700 dark:text-white"
          placeholder="Search name, part number or family"
          aria-label="Search box"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          autoComplete="off"
        />

        {itemFamilies.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by family">
            <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Family</span>
            <button
              type="button"
              onClick={() => setFamilyFilter("")}
              aria-pressed={!familyFilter}
              className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                !familyFilter
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
              }`}
            >
              All
            </button>
            {itemFamilies.map((family) => (
              <button
                key={family}
                type="button"
                onClick={() => setFamilyFilter(familyFilter === family ? "" : family)}
                aria-pressed={familyFilter === family}
                className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  familyFilter === family
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200"
                }`}
              >
                {family}
              </button>
            ))}
          </div>
        )}

        {items.length > 0 && (
          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
              <span className="text-sm text-gray-600 dark:text-gray-400">
                Showing{" "}
                <strong className="text-gray-800 dark:text-gray-200">{displayItems.length}</strong>
                {searchInput.trim() || familyFilter ? <> of {items.length} items</> : ` item${items.length !== 1 ? "s" : ""}`}
              </span>
              {(searchInput.trim() || familyFilter) && displayItems.length === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setFamilyFilter("");
                  }}
                  className="text-sm text-blue-600 hover:underline dark:text-blue-400"
                >
                  Clear filters
                </button>
              )}
            </div>
            <div className="max-h-[min(70vh,560px)] overflow-y-auto rounded-lg border-2 border-gray-200 bg-white shadow-md dark:border-gray-600 dark:bg-gray-800">
              {displayItems.length === 0 ? (
                <div className="p-8 text-center text-gray-500 dark:text-gray-400">
                  No items match. Clear the search or family filter to see all items.
                </div>
              ) : (
                displayItems.map((item) => renderItemRow(item))
              )}
            </div>
          </div>
        )}

        {items.length === 0 && project && (
          <div className="mt-6 rounded-lg border border-gray-200 bg-white p-8 text-center text-gray-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-400">
            No items found for this project
            {test_area ? " and test area" : ""}.
          </div>
        )}
      </div>

      <RequestTray
        lines={tray}
        onChangeQty={changeTrayQty}
        onRemove={removeFromTray}
        onClear={clearTray}
        onSubmit={submitTray}
        submitting={submitting}
        requiresFixture={requiresFixture}
        equipmentLabel={equipmentLabel}
        fixtures={fixtures}
        fixtureId={fixtureId}
        onFixtureChange={setFixtureId}
        remarks={remarks}
        onRemarksChange={setRemarks}
        error={trayError}
        pulse={trayPulse}
      />
    </div>
  );
}
