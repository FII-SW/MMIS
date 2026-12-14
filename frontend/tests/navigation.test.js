import test from "node:test";
import assert from "node:assert/strict";
import { smartBack, backToParent, navigateFrom, linkFrom } from "../src/utils/navigation.js";

const recorder = () => {
  const calls = [];
  const fn = (...args) => calls.push(args);
  fn.calls = calls;
  return fn;
};
const here = { pathname: "/dashboard/item", search: "?a=1", state: null };

test("navigateFrom remembers the current screen", () => {
  const nav = recorder();
  navigateFrom(nav, here, "/next");
  assert.deepEqual(nav.calls[0], ["/next", { state: { from: "/dashboard/item?a=1" } }]);
  assert.deepEqual(linkFrom(here), { from: "/dashboard/item?a=1" });
});

test("backToParent prefers `from`, otherwise the fixed parent", () => {
  const a = recorder();
  backToParent(a, { ...here, state: { from: "/maintenance/todo" } }, "/parent");
  assert.deepEqual(a.calls[0], ["/maintenance/todo"]);
  const b = recorder();
  backToParent(b, here, "/parent");
  assert.deepEqual(b.calls[0], ["/parent"]);
});

test("backToParent ignores an unsafe or self-referencing `from`", () => {
  for (const from of ["https://evil.example", "//evil", "/dashboard/item?a=1", 42]) {
    const nav = recorder();
    backToParent(nav, { ...here, state: { from } }, "/parent");
    assert.deepEqual(nav.calls[0], ["/parent"], String(from));
  }
});

test("smartBack: from, then history, then fallback", () => {
  const a = recorder();
  smartBack(a, { ...here, state: { from: "/x" } }, "/fb");
  assert.deepEqual(a.calls[0], ["/x"]);

  globalThis.window = { history: { length: 3 } };
  const b = recorder();
  smartBack(b, here, "/fb");
  assert.deepEqual(b.calls[0], [-1]);

  globalThis.window = { history: { length: 1 } };
  const c = recorder();
  smartBack(c, here, "/fb");
  assert.deepEqual(c.calls[0], ["/fb"]);
  delete globalThis.window;
});
