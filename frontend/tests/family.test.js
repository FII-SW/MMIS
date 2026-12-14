import test from "node:test";
import assert from "node:assert/strict";
import { cleanFamily, familyKey, similarityKey, compareFamily } from "../src/utils/family.js";

test("cleanFamily trims and collapses whitespace", () => {
  assert.equal(cleanFamily("  Black   fan "), "Black fan");
  assert.equal(cleanFamily(null), "");
});

test("familyKey ignores case and spacing", () => {
  assert.equal(familyKey("Black  Fan"), familyKey("black fan"));
});

test("similarityKey ignores word order, punctuation and plurals", () => {
  assert.equal(similarityKey("fan black"), similarityKey("Black fans"));
  assert.equal(similarityKey("black-fan"), similarityKey("Black fan"));
  assert.notEqual(similarityKey("Black fan"), similarityKey("White fan"));
});

test("compareFamily classifies what was typed", () => {
  const known = ["Black fan", "Power cable"];
  assert.equal(compareFamily("", known), null);
  assert.deepEqual(compareFamily("Black fan", known), { kind: "exact", name: "Black fan" });
  assert.deepEqual(compareFamily("black FAN", known), { kind: "case", name: "Black fan" });
  assert.deepEqual(compareFamily("Fans black", known), { kind: "similar", name: "Black fan" });
  assert.deepEqual(compareFamily("Heat sink", known), { kind: "new" });
});
