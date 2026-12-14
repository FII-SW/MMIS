import { useEffect, useMemo, useState, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { smartBack } from "../utils/navigation";
import API from "../api";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import { useNotifications } from "../contexts/NotificationContext";
import { apiErrorMessage } from "../utils/apiError";
import { getTokenSession, hasAdminAccess } from "../utils/auth";
import { getProjects } from "../utils/projects";
import { getTestAreas } from "../utils/testAreas";

const PR_STATUS_OPTIONS = [
  { value: "open", label: "Open" },
  { value: "ordered", label: "Ordered" },
  { value: "received", label: "Received" },
  { value: "cancelled", label: "Cancelled" },
];

function suggestedQty(item) {
  const current = Number(item.item_current_quantity) || 0;
  const min = Number(item.item_min_count) || 0;
  return Math.max(1, min - current || min || 1);
}

function prStatusClass(status) {
  switch (status) {
    case "ordered":
      return "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/40 dark:text-blue-200 dark:border-blue-700";
    case "received":
      return "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-700";
    case "cancelled":
      return "bg-slate-100 text-slate-600 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600";
    default:
      return "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-700";
  }
}

function emptyPrForm(item) {
  return {
    pr_number: "",
    quantity_requested: String(item ? suggestedQty(item) : 1),
    details: "",
    vendor: "",
    status: "open",
  };
}

export default function AlertsPage() {
  const ROWS_PER_PAGE = 20;
  const [allLowStockItems, setAllLowStockItems] = useState([]);
  const [filteredItems, setFilteredItems] = useState([]);
  const [prsByItem, setPrsByItem] = useState({});
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedTestArea, setSelectedTestArea] = useState("");
  const [loading, setLoading] = useState(true);
  const [prModal, setPrModal] = useState(null); // { item, existing? }
  const [prForm, setPrForm] = useState(emptyPrForm());
  const [prSaving, setPrSaving] = useState(false);
  const [prError, setPrError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const { addNotification } = useNotifications();
  const canRaisePr = hasAdminAccess(getTokenSession()?.role);

  const [showProjectDropdown, setShowProjectDropdown] = useState(false);
  const [showTestAreaDropdown, setShowTestAreaDropdown] = useState(false);
  const [projectSearch, setProjectSearch] = useState("");
  const [testAreaSearch, setTestAreaSearch] = useState("");
  const projectRef = useRef(null);
  const testAreaRef = useRef(null);

  const loadPrs = () =>
    API.get("/purchase-requisitions/", { params: { active_only: true } })
      .then((res) => {
        const map = {};
        (res.data || []).forEach((pr) => {
          if (!map[pr.item_id] || pr.pr_id > map[pr.item_id].pr_id) {
            map[pr.item_id] = pr;
          }
        });
        setPrsByItem(map);
      })
      .catch(() => setPrsByItem({}));

  useEffect(() => {
    setLoading(true);
    Promise.all([
      API.get("/alerts/low-stock").then((res) => setAllLowStockItems(res.data || [])),
      loadPrs(),
    ])
      .catch((err) => {
        console.error("Error loading low stock items:", err);
        setAllLowStockItems([]);
      })
      .finally(() => setLoading(false));
  }, []);

  const uniqueProjectsFromData = [...new Set(allLowStockItems.map((item) => item.project_name).filter(Boolean))];
  const customProjects = getProjects();
  const uniqueProjects = [...new Set([...customProjects, ...uniqueProjectsFromData])].sort();
  const uniqueTestAreas = getTestAreas(allLowStockItems.map((item) => item.test_area));

  const filteredProjects = uniqueProjects.filter((project) =>
    project.toLowerCase().includes(projectSearch.toLowerCase())
  );
  const filteredTestAreas = uniqueTestAreas.filter((area) =>
    area.toLowerCase().includes(testAreaSearch.toLowerCase())
  );

  useEffect(() => {
    let filtered = allLowStockItems;
    if (selectedProject) {
      filtered = filtered.filter((item) => item.project_name === selectedProject);
    }
    if (selectedTestArea) {
      filtered = filtered.filter((item) => item.test_area === selectedTestArea);
    }
    setFilteredItems(filtered);
  }, [allLowStockItems, selectedProject, selectedTestArea]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedProject, selectedTestArea, allLowStockItems]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (projectRef.current && !projectRef.current.contains(event.target)) {
        setShowProjectDropdown(false);
      }
      if (testAreaRef.current && !testAreaRef.current.contains(event.target)) {
        setShowTestAreaDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (selectedProject) setProjectSearch(selectedProject);
  }, [selectedProject]);

  useEffect(() => {
    if (selectedTestArea) setTestAreaSearch(selectedTestArea);
  }, [selectedTestArea]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / ROWS_PER_PAGE));
  const startIndex = (currentPage - 1) * ROWS_PER_PAGE;
  const paginatedItems = filteredItems.slice(startIndex, startIndex + ROWS_PER_PAGE);

  const getVisiblePages = () => {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, index) => index + 1);
    }
    if (currentPage === 1 || currentPage === totalPages) {
      return [1, "...", totalPages];
    }
    return [1, "...", currentPage, "...", totalPages];
  };

  const openRaisePr = (item) => {
    const existing = prsByItem[item.item_id];
    setPrModal({ item, existing: existing || null });
    if (existing) {
      setPrForm({
        pr_number: existing.pr_number || "",
        quantity_requested: String(existing.quantity_requested || suggestedQty(item)),
        details: existing.details || "",
        vendor: existing.vendor || "",
        status: existing.status || "open",
      });
    } else {
      setPrForm(emptyPrForm(item));
    }
    setPrError("");
  };

  const closePrModal = () => {
    if (prSaving) return;
    setPrModal(null);
    setPrError("");
  };

  const savePr = async () => {
    if (!prModal?.item) return;
    const qty = Math.floor(Number(prForm.quantity_requested));
    if (!Number.isInteger(qty) || qty < 1) {
      setPrError("Quantity must be a whole number of at least 1.");
      return;
    }
    setPrSaving(true);
    setPrError("");
    const body = {
      pr_number: prForm.pr_number.trim() || null,
      quantity_requested: qty,
      details: prForm.details.trim() || null,
      vendor: prForm.vendor.trim() || null,
      status: prForm.status || "open",
    };
    try {
      if (prModal.existing) {
        await API.put(`/purchase-requisitions/${prModal.existing.pr_id}`, body);
        addNotification(`PR updated for ${prModal.item.item_name}.`);
      } else {
        await API.post("/purchase-requisitions/", {
          item_id: prModal.item.item_id,
          ...body,
        });
        addNotification(`PR raised for ${prModal.item.item_name}.`);
      }
      await loadPrs();
      setPrModal(null);
    } catch (err) {
      setPrError(apiErrorMessage(err, "Could not save PR."));
    } finally {
      setPrSaving(false);
    }
  };

  const withOpenPr = useMemo(
    () => filteredItems.filter((item) => prsByItem[item.item_id]).length,
    [filteredItems, prsByItem]
  );

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />

      <PageHeaderWithBack title="Low Stock" onBack={() => smartBack(navigate, location)} />

      <div className="mx-auto mb-6 max-w-6xl px-4 sm:px-6">
        <div className="mb-4 rounded-lg bg-white p-4 shadow transition-colors dark:bg-gray-800">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-600 dark:text-gray-300">
              {canRaisePr
                ? "Admin / Super Admin can raise a PR and enter PR number, qty, vendor, and details."
                : "Open PRs show on rows when an admin has raised them."}
            </p>
            {!loading && filteredItems.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-gray-400">
                {withOpenPr} of {filteredItems.length} with active PR
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="relative" ref={projectRef}>
              <label className="mb-2 block text-sm font-semibold text-gray-700 dark:text-gray-300">
                Filter by Project Name
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => {
                    setProjectSearch(e.target.value);
                    setShowProjectDropdown(true);
                  }}
                  onFocus={() => setShowProjectDropdown(true)}
                  placeholder="Select Project Name"
                  className="w-full rounded-md border border-gray-300 p-3 transition-colors focus:border-transparent focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
                {selectedProject && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedProject("");
                      setProjectSearch("");
                    }}
                    className="absolute right-10 top-1/2 -translate-y-1/2 transform text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                  >
                    ✕
                  </button>
                )}
              </div>
              {showProjectDropdown && (
                <div className="dropdown-menu absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border-2 border-gray-200 bg-white shadow-xl transition-colors dark:border-gray-600 dark:bg-gray-700">
                  {filteredProjects.length > 0 ? (
                    filteredProjects.map((proj) => (
                      <div
                        key={proj}
                        onClick={() => {
                          setSelectedProject(proj);
                          setProjectSearch(proj);
                          setShowProjectDropdown(false);
                        }}
                        className={`cursor-pointer p-2 text-gray-700 hover:bg-blue-50 dark:text-gray-300 dark:hover:bg-gray-600 ${
                          selectedProject === proj ? "bg-blue-100 dark:bg-gray-600" : ""
                        }`}
                      >
                        {proj}
                      </div>
                    ))
                  ) : (
                    <div className="p-2 text-gray-500 dark:text-gray-400">No project found</div>
                  )}
                </div>
              )}
            </div>

            <div className="relative" ref={testAreaRef}>
              <label className="mb-2 block text-sm font-semibold text-gray-700 dark:text-gray-300">
                Filter by Test Area
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={testAreaSearch}
                  onChange={(e) => {
                    setTestAreaSearch(e.target.value);
                    setShowTestAreaDropdown(true);
                  }}
                  onFocus={() => setShowTestAreaDropdown(true)}
                  placeholder="Select Test Area"
                  className="w-full rounded-md border border-gray-300 p-3 transition-colors focus:border-transparent focus:outline-none focus:ring-2 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                />
                {selectedTestArea && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTestArea("");
                      setTestAreaSearch("");
                    }}
                    className="absolute right-10 top-1/2 -translate-y-1/2 transform text-gray-400 hover:text-gray-600 dark:text-gray-500 dark:hover:text-gray-300"
                  >
                    ✕
                  </button>
                )}
              </div>
              {showTestAreaDropdown && (
                <div className="dropdown-menu absolute z-10 mt-1 max-h-60 w-full overflow-auto rounded-lg border-2 border-gray-200 bg-white shadow-xl transition-colors dark:border-gray-600 dark:bg-gray-700">
                  {filteredTestAreas.length > 0 ? (
                    filteredTestAreas.map((area) => (
                      <div
                        key={area}
                        onClick={() => {
                          setSelectedTestArea(area);
                          setTestAreaSearch(area);
                          setShowTestAreaDropdown(false);
                        }}
                        className={`cursor-pointer p-2 text-gray-700 hover:bg-blue-50 dark:text-gray-300 dark:hover:bg-gray-600 ${
                          selectedTestArea === area ? "bg-blue-100 dark:bg-gray-600" : ""
                        }`}
                      >
                        {area}
                      </div>
                    ))
                  ) : (
                    <div className="p-2 text-gray-500 dark:text-gray-400">No test area found</div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto mb-6 max-w-6xl px-4 sm:px-6">
        <div className="rounded-lg bg-white p-4 shadow transition-colors dark:bg-gray-800">
          {loading ? (
            <p className="text-gray-500 dark:text-gray-400">Loading...</p>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 text-center text-gray-500 dark:text-gray-400">
              <p className="text-xl">No low stock items found</p>
              <p className="mt-2 text-sm">
                {selectedTestArea || selectedProject
                  ? "No items below minimum count for selected filters"
                  : "All items are above their minimum count"}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-gray-100 dark:border-gray-600 dark:bg-gray-700">
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">ID</th>
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">Name</th>
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">Part Number</th>
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">Current Qty</th>
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">Min Count</th>
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">Project</th>
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">Test Area</th>
                    <th className="p-3 text-left text-gray-700 dark:text-gray-300">PR</th>
                    {canRaisePr && (
                      <th className="p-3 text-right text-gray-700 dark:text-gray-300">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {paginatedItems.map((item) => {
                    const percentage =
                      item.item_min_count > 0
                        ? (item.item_current_quantity / item.item_min_count) * 100
                        : 0;
                    const isCritical = percentage < 50;
                    const pr = prsByItem[item.item_id];

                    return (
                      <tr
                        key={item.item_id}
                        className={`border-b dark:border-gray-700 ${
                          isCritical
                            ? "bg-orange-50 hover:bg-orange-100 dark:bg-orange-900/20 dark:hover:bg-orange-900/30"
                            : "bg-yellow-50 hover:bg-yellow-100 dark:bg-yellow-900/20 dark:hover:bg-yellow-900/30"
                        }`}
                      >
                        <td className="p-3 text-gray-800 dark:text-gray-200">{item.item_id}</td>
                        <td className="p-3 font-medium text-gray-800 dark:text-gray-200">
                          {item.item_name}
                          {item.item_part_number ? (
                            <div className="text-xs font-normal text-gray-500 dark:text-gray-400">
                              {item.item_manufacturer || "—"}
                            </div>
                          ) : null}
                        </td>
                        <td className="p-3 text-gray-800 dark:text-gray-200">
                          {item.item_part_number || "N/A"}
                        </td>
                        <td className="p-3">
                          <span className="font-bold text-red-600 dark:text-red-400">
                            {item.item_current_quantity}
                          </span>
                          {item.item_unit ? (
                            <span className="ml-1 text-xs text-gray-500">{item.item_unit}</span>
                          ) : null}
                        </td>
                        <td className="p-3 text-gray-800 dark:text-gray-200">{item.item_min_count}</td>
                        <td className="p-3 text-gray-800 dark:text-gray-200">
                          {item.project_name || "N/A"}
                        </td>
                        <td className="p-3 text-gray-800 dark:text-gray-200">
                          {item.test_area || "N/A"}
                        </td>
                        <td className="p-3">
                          {pr ? (
                            <div className="max-w-[14rem]">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${prStatusClass(
                                  pr.status
                                )}`}
                              >
                                {PR_STATUS_OPTIONS.find((o) => o.value === pr.status)?.label ||
                                  pr.status}
                              </span>
                              <div className="mt-1 text-xs font-semibold text-slate-800 dark:text-gray-200">
                                {pr.pr_number || `PR #${pr.pr_id}`}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-gray-400">
                                Qty {pr.quantity_requested}
                                {pr.vendor ? ` · ${pr.vendor}` : ""}
                              </div>
                              {pr.details ? (
                                <div
                                  className="mt-0.5 line-clamp-2 text-[11px] text-slate-600 dark:text-gray-300"
                                  title={pr.details}
                                >
                                  {pr.details}
                                </div>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">No PR</span>
                          )}
                        </td>
                        {canRaisePr && (
                          <td className="p-3 text-right">
                            <button
                              type="button"
                              onClick={() => openRaisePr(item)}
                              className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                            >
                              {pr ? "Edit PR" : "Raise PR"}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!loading && filteredItems.length > ROWS_PER_PAGE && (
            <div className="sticky bottom-0 z-10 border-t border-gray-200 bg-white px-4 py-3 dark:border-gray-700 dark:bg-gray-800">
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                  disabled={currentPage === 1}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    currentPage === 1
                      ? "cursor-not-allowed bg-gray-100 text-gray-400 dark:bg-gray-700 dark:text-gray-500"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                  }`}
                >
                  Previous
                </button>

                {getVisiblePages().map((item, index) =>
                  item === "..." ? (
                    <span
                      key={`ellipsis-${index}`}
                      className="min-w-9 px-2 py-1.5 text-center text-sm text-gray-500 dark:text-gray-400"
                    >
                      ...
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCurrentPage(item)}
                      className={`min-w-9 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                        currentPage === item
                          ? "bg-blue-600 text-white dark:bg-blue-700"
                          : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                      }`}
                    >
                      {item}
                    </button>
                  )
                )}

                <button
                  type="button"
                  onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={currentPage === totalPages}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    currentPage === totalPages
                      ? "cursor-not-allowed bg-gray-100 text-gray-400 dark:bg-gray-700 dark:text-gray-500"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
                  }`}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {prModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-gray-800">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {prModal.existing ? "Edit PR" : "Raise PR"}
                </h2>
                <p className="text-xs text-slate-500 dark:text-gray-400">
                  {prModal.item.item_name}
                  {prModal.item.project_name ? ` · ${prModal.item.project_name}` : ""}
                  {prModal.item.test_area ? ` · ${prModal.item.test_area}` : ""}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-gray-400">
                  Stock {prModal.item.item_current_quantity} / min {prModal.item.item_min_count}
                </p>
              </div>
              <button
                type="button"
                onClick={closePrModal}
                className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-100 dark:hover:bg-gray-800"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3 px-4 py-4">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                  PR number / reference
                </span>
                <input
                  type="text"
                  value={prForm.pr_number}
                  onChange={(e) => setPrForm((prev) => ({ ...prev, pr_number: e.target.value }))}
                  placeholder="e.g. PR-2026-0142"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                    Qty requested <span className="text-red-500">*</span>
                  </span>
                  <input
                    type="number"
                    min={1}
                    value={prForm.quantity_requested}
                    onChange={(e) =>
                      setPrForm((prev) => ({ ...prev, quantity_requested: e.target.value }))
                    }
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                    Status
                  </span>
                  <select
                    value={prForm.status}
                    onChange={(e) => setPrForm((prev) => ({ ...prev, status: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                  >
                    {PR_STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                  Vendor
                </span>
                <input
                  type="text"
                  value={prForm.vendor}
                  onChange={(e) => setPrForm((prev) => ({ ...prev, vendor: e.target.value }))}
                  placeholder="Optional vendor"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                />
              </label>

              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-600 dark:text-gray-300">
                  PR details
                </span>
                <textarea
                  rows={3}
                  value={prForm.details}
                  onChange={(e) => setPrForm((prev) => ({ ...prev, details: e.target.value }))}
                  placeholder="Mention PR details, urgency, PO link, notes…"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                />
              </label>

              {prError && (
                <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  {prError}
                </p>
              )}
            </div>

            <div className="flex gap-2 border-t border-slate-100 px-4 py-3 dark:border-gray-800">
              <button
                type="button"
                onClick={closePrModal}
                disabled={prSaving}
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={savePr}
                disabled={prSaving}
                className="flex-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {prSaving ? "Saving…" : prModal.existing ? "Save PR" : "Raise PR"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
