import { useEffect, useState, useRef } from "react";
import { hasAdminAccess, isSuperAdminUser } from "../utils/auth";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { backToParent } from "../utils/navigation";
import API from "../api";
import AccessDenied from "../components/AccessDenied";
import Header from "../components/Header";
import PageHeaderWithBack from "../components/PageHeaderWithBack";
import PageLoadingState from "../components/PageLoadingState";
import ProjectSelector from "../components/ProjectSelector";
import FixtureCategoryField from "../components/FixtureCategoryField";
import FixtureDescriptorFields from "../components/FixtureDescriptorFields";
import FixtureLifecycleFields from "../components/maintenance/FixtureLifecycleFields";
import { apiErrorMessage } from "../utils/apiError";
import { isOnHold } from "../utils/fixtureLifecycle";
import { textMatchesSearch } from "../utils/searchText";
import { testAreasForProject } from "../utils/testAreas";
import {
  categoryRequiredForTestArea,
  composeFixtureName,
  defaultCategoryForTestArea,
  normalizeCategoryToken,
  parseFixtureNameParts,
} from "../utils/fixtureNaming";

export default function RestockEditFixturePage({
  embedded = false,
  fixtureId: fixtureIdProp,
  onBack,
  onSuccess,
} = {}) {
  const { fixture_id: fixtureIdParam } = useParams();
  const fixture_id = fixtureIdProp || fixtureIdParam;
  const navigate = useNavigate();
  const location = useLocation();

  const [fixture, setFixture] = useState(null);
  const [formData, setFormData] = useState({
    fixture_id: "",
    fixture_name: "",
    test_area: "",
    category: "",
    project_name: "",
    fixture_number: "", // Extracted number from fixture_name
    asset_tag: "",
    fixture_serial_number: "",
    manufacturer: "",
    production_line: "",
    lifecycle_status: "production",
    hold_reason: "",
  });
  const [accessLevel, setAccessLevel] = useState(null);
  const [loading, setLoading] = useState(true);

  // Dropdown states
  const [showTestAreaDropdown, setShowTestAreaDropdown] = useState(false);
  const [testAreaSearch, setTestAreaSearch] = useState("");
  const testAreaRef = useRef(null);

  const testAreas = testAreasForProject(formData.project_name);
  const filteredTestAreas = testAreas.filter((area) =>
    textMatchesSearch([area], testAreaSearch)
  );

  // Load access level from token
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

  // Load fixture details
  useEffect(() => {
    if (!fixture_id) return;
    
    API.get(`/fixtures/${fixture_id}`)
      .then((res) => {
        const fixtureData = res.data;
        setFixture(fixtureData);
        const projectName = fixtureData.project_name || "";
        const testArea = fixtureData.test_area || "";
        const parsed = parseFixtureNameParts(
          fixtureData.fixture_name || "",
          projectName,
          testArea,
          fixtureData.category || ""
        );
        setFormData({
          fixture_id: fixtureData.fixture_id || "",
          fixture_name: fixtureData.fixture_name || "",
          test_area: testArea,
          category: parsed.category || defaultCategoryForTestArea(testArea),
          project_name: projectName,
          fixture_number: parsed.fixtureNumber,
          asset_tag: fixtureData.asset_tag || "",
          fixture_serial_number: fixtureData.fixture_serial_number || "",
          manufacturer: fixtureData.manufacturer || "",
          production_line: fixtureData.production_line || "",
          lifecycle_status: fixtureData.lifecycle_status || "production",
          hold_reason: fixtureData.hold_reason || "",
        });
        setTestAreaSearch(testArea);
      })
      .catch((err) => console.error("Error loading fixture:", err));
  }, [fixture_id]);

  // Auto-generate fixture_name from project, test area, category, and number
  useEffect(() => {
    if (formData.project_name && formData.test_area && formData.fixture_number) {
      const generatedName = composeFixtureName({
        projectName: formData.project_name,
        testArea: formData.test_area,
        category: formData.category,
        fixtureNumber: formData.fixture_number,
      });
      setFormData((prev) => ({
        ...prev,
        fixture_name: generatedName,
      }));
    }
  }, [formData.project_name, formData.test_area, formData.category, formData.fixture_number]);

  // Close dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (testAreaRef.current && !testAreaRef.current.contains(event.target)) {
        setShowTestAreaDropdown(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Check if user is admin
  const handleBack = () => {
    if (onBack) onBack();
    else backToParent(navigate, location, "/dashboard/restock/project");
  };

  if (loading) {
    if (embedded) return <p className="text-sm text-gray-500 dark:text-gray-400">Loading…</p>;
    return (
      <PageLoadingState title="Edit Fixture" onBack={handleBack} />
    );
  }

  if (accessLevel !== "admin") {
    if (embedded) {
      return <p className="text-sm text-red-600 dark:text-red-400">Admin access required to edit fixtures.</p>;
    }
    return <AccessDenied feature="the Restock feature" backTo="/dashboard" />;
  }

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleUpdate = async () => {
    if (!formData.fixture_number) {
      alert("Please fill in Fixture Number");
      return;
    }
    if (!formData.project_name) {
      alert("Please fill in Project Name");
      return;
    }
    if (!formData.test_area) {
      alert("Please fill in Test Area");
      return;
    }
    const category = normalizeCategoryToken(formData.category);
    if (categoryRequiredForTestArea(formData.test_area) && !category) {
      alert("Category is required (e.g. V3AD, V2Ah, Agora).");
      return;
    }
    if (isOnHold(formData.lifecycle_status) && !formData.hold_reason) {
      alert("Select a hold location: Warehouse, PM, or N/A.");
      return;
    }

    const finalFixtureName = composeFixtureName({
      projectName: formData.project_name,
      testArea: formData.test_area,
      category,
      fixtureNumber: formData.fixture_number,
    });

    try {
      await API.put(`/fixtures/${fixture_id}`, {
        fixture_name: finalFixtureName,
        project_name: formData.project_name,
        test_area: formData.test_area,
        category: category || null,
        asset_tag: formData.asset_tag.trim(),
        fixture_serial_number: formData.fixture_serial_number.trim(),
        manufacturer: formData.manufacturer.trim() || null,
        production_line: formData.production_line.trim() || null,
        lifecycle_status: formData.lifecycle_status || "production",
        hold_reason: isOnHold(formData.lifecycle_status) ? formData.hold_reason : null,
      });

      alert("Fixture updated successfully!");
      if (onSuccess) onSuccess();
      else navigate("/dashboard/reports/current-inventory");
    } catch (err) {
      console.error(err);
      alert(apiErrorMessage(err, "Failed to update fixture."));
    }
  };

  const handleDelete = async () => {
    const confirmed = window.confirm(
      "Permanently delete this fixture?\n\n" +
        "This only works if it has no PM records and no item requests or returns. It cannot be undone."
    );
    if (!confirmed) return;
    try {
      await API.delete(`/fixtures/${fixture_id}`);
      alert("Fixture deleted.");
      if (onSuccess) onSuccess();
      else navigate("/dashboard/reports/current-inventory");
    } catch (err) {
      alert("Could not delete the fixture: " + apiErrorMessage(err, err.message));
    }
  };

  if (!fixture) {
    if (embedded) return <p className="text-sm text-gray-500 dark:text-gray-400">Loading fixture…</p>;
    return (
      <PageLoadingState title="Edit Fixture" onBack={handleBack} message="Loading fixture..." />
    );
  }

  const formBody = (
      <div className={embedded ? "mx-auto max-w-2xl" : "max-w-2xl mx-auto px-8"}>
        {/* FORM */}
        <div className="bg-white dark:bg-gray-800 border dark:border-gray-700 rounded-xl shadow-lg p-8 mb-8 transition-colors">
          <div className="space-y-6">
            {/* Fixture ID - Read Only */}
            <div>
              <label className="block mb-2 font-semibold text-gray-700 dark:text-gray-300">Fixture ID</label>
              <input
                type="text"
                value={formData.fixture_id}
                readOnly
                className="w-full p-3 border dark:border-gray-600 border-gray-300 rounded-md bg-gray-100 dark:bg-gray-700 dark:text-gray-300 transition-colors"
              />
            </div>

            {/* Project Name - Searchable Dropdown */}
            <div>
              <label className="block mb-2 font-semibold text-gray-700 dark:text-gray-300">
                Project Name <span className="text-red-500">*</span>
              </label>
              <ProjectSelector
                value={formData.project_name}
                onChange={(e) => {
                  setFormData((prev) => ({ ...prev, project_name: e.target.value }));
                }}
                placeholder="Select Project Name"
                required
                className="w-full p-3"
              />
            </div>

            {/* Test Area - Searchable Dropdown */}
            <div className="relative" ref={testAreaRef}>
              <label className="block mb-2 font-semibold text-gray-700 dark:text-gray-300">
                Test Area <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                value={testAreaSearch}
                onChange={(e) => {
                  setTestAreaSearch(e.target.value);
                  setShowTestAreaDropdown(true);
                }}
                onFocus={() => setShowTestAreaDropdown(true)}
                placeholder="Select Test Area"
                className="w-full p-3 border dark:border-gray-600 dark:bg-gray-700 dark:text-white border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
              />
              {showTestAreaDropdown && (
                <div className="dropdown-menu absolute z-10 w-full mt-1 bg-white dark:bg-gray-700 border-2 border-gray-200 dark:border-gray-600 rounded-lg shadow-xl max-h-60 overflow-auto transition-colors">
                  {filteredTestAreas.length > 0 ? (
                    filteredTestAreas.map((area) => (
                      <div
                        key={area}
                        onClick={() => {
                          setFormData((prev) => ({
                            ...prev,
                            test_area: area,
                            category: prev.category,
                          }));
                          setTestAreaSearch(area);
                          setShowTestAreaDropdown(false);
                        }}
                        className="p-2 hover:bg-blue-50 dark:hover:bg-gray-600 cursor-pointer text-gray-700 dark:text-gray-300 transition-colors"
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

            <FixtureCategoryField
              testArea={formData.test_area}
              value={formData.category}
              onChange={(category) => setFormData((prev) => ({ ...prev, category }))}
            />

            <div>
              <label className="block mb-2 font-semibold text-gray-700 dark:text-gray-300">
                Production status
              </label>
              <FixtureLifecycleFields
                lifecycleStatus={formData.lifecycle_status}
                holdReason={formData.hold_reason}
                onChange={(field, value) => setFormData((prev) => ({ ...prev, [field]: value }))}
                labelClassName="mb-2 block font-semibold text-gray-700 dark:text-gray-300"
              />
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Production / On Hold / Development. On Hold and Development are left out of PM overdue.
              </p>
            </div>

            {/* Fixture Number */}
            <div>
              <label className="block mb-2 font-semibold text-gray-700 dark:text-gray-300">
                Fixture Number <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                name="fixture_number"
                value={formData.fixture_number}
                onChange={handleChange}
                className="w-full p-3 border dark:border-gray-600 dark:bg-gray-700 dark:text-white border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                required
                placeholder="e.g., 01 or A01"
              />
              {formData.project_name && formData.test_area && formData.fixture_number && (
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
                  Full Fixture Name: <span className="font-semibold text-blue-600 dark:text-blue-400">
                    {composeFixtureName({
                      projectName: formData.project_name,
                      testArea: formData.test_area,
                      category: formData.category,
                      fixtureNumber: formData.fixture_number,
                    })}
                  </span>
                </p>
              )}
            </div>

            {/* Asset Tag */}
            <div>
              <label className="block mb-2 font-semibold text-gray-700 dark:text-gray-300">
                Asset Tag
              </label>
              <input
                type="text"
                name="asset_tag"
                value={formData.asset_tag}
                onChange={handleChange}
                className="w-full p-3 border dark:border-gray-600 dark:bg-gray-700 dark:text-white border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                placeholder="Enter asset tag (optional)"
              />
            </div>

            {/* Fixture Serial Number */}
            <div>
              <label className="block mb-2 font-semibold text-gray-700 dark:text-gray-300">
                Fixture Serial Number
              </label>
              <input
                type="text"
                name="fixture_serial_number"
                value={formData.fixture_serial_number}
                onChange={handleChange}
                className="w-full p-3 border dark:border-gray-600 dark:bg-gray-700 dark:text-white border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-colors"
                placeholder="Enter fixture serial number (optional)"
              />
            </div>

            <FixtureDescriptorFields
              manufacturer={formData.manufacturer}
              productionLine={formData.production_line}
              onChange={(name, value) => setFormData((prev) => ({ ...prev, [name]: value }))}
            />
          </div>
        </div>

        {/* ACTION BUTTONS */}
        <div className="flex justify-center gap-6 mb-8">
          <button
            className="px-8 py-3 bg-blue-200 dark:bg-blue-700 dark:text-white text-blue-800 rounded-md hover:bg-blue-300 dark:hover:bg-blue-600 shadow-md font-medium transition-colors"
            onClick={handleBack}
          >
            Back
          </button>

          <button
            className="px-8 py-3 bg-green-600 dark:bg-green-700 text-white rounded-md hover:bg-green-700 dark:hover:bg-green-600 shadow-md font-medium transition-colors"
            onClick={handleUpdate}
          >
            Update Fixture
          </button>

          {isSuperAdminUser() && (
            <button
              className="px-8 py-3 border border-red-300 text-red-700 dark:border-red-800 dark:text-red-300 rounded-md hover:bg-red-50 dark:hover:bg-red-900/20 font-medium transition-colors"
              onClick={handleDelete}
            >
              Delete Fixture
            </button>
          )}
        </div>
      </div>
  );

  if (embedded) return formBody;

  return (
    <div className="min-h-screen bg-transparent transition-colors">
      <Header />
      <PageHeaderWithBack title="Edit Fixture" onBack={handleBack} />
      {formBody}
    </div>
  );
}

