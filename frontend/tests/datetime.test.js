import test from "node:test";
import assert from "node:assert/strict";
import { formatDateTimeCentral } from "../src/utils/datetime.js";

test("UTC transaction time is shown as Chicago CT", () => {
  assert.equal(formatDateTimeCentral("2026-12-29T15:31:00Z"), "12/29/26 9:31 AM CT");
  assert.equal(formatDateTimeCentral("2026-12-29T15:31:00"), "12/29/26 9:31 AM CT");
  assert.equal(formatDateTimeCentral("2026-12-29T09:31:00-06:00"), "12/29/26 9:31 AM CT");
});
