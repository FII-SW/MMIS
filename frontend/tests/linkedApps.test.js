import test from "node:test";
import assert from "node:assert/strict";
import { resolveL6Url, buildLinkedApps, DEFAULT_L6_DASHBOARD_URL } from "../src/config/linkedApps.js";

test("Super Admin setting wins over env and default", () => {
  assert.equal(resolveL6Url({ serverUrl: "http://a.example/x", envUrl: "http://b.example" }), "http://a.example/x");
});

test("env is used when no server value", () => {
  assert.equal(resolveL6Url({ serverUrl: "", envUrl: "https://b.example" }), "https://b.example");
});

test("invalid values fall back to the default", () => {
  assert.equal(resolveL6Url({ serverUrl: "javascript:alert(1)", envUrl: "ftp://x" }), DEFAULT_L6_DASHBOARD_URL);
  assert.equal(resolveL6Url(), DEFAULT_L6_DASHBOARD_URL);
});

test("launcher link uses the server value", () => {
  const [app] = buildLinkedApps({ l6_dashboard_url: "http://10.0.0.1/dash" });
  assert.equal(app.href, "http://10.0.0.1/dash");
});
