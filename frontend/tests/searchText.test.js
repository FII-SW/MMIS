import test from "node:test";
import assert from "node:assert/strict";
import { textMatchesSearch } from "../src/utils/searchText.js";

test("spaced and punctuated item names match", () => {
  assert.equal(textMatchesSearch(["FBT_Mobo cable", "PN-100"], "FBT Mobo"), true);
  assert.equal(textMatchesSearch(["Bondi Beach"], "bondi beach"), true);
  assert.equal(textMatchesSearch(["Keysight"], "Keysight 41"), false);
});

test("short tokens do not match inside longer words", () => {
  assert.equal(textMatchesSearch(["FBT_Mobo"], "BO"), false);
  assert.equal(textMatchesSearch(["Mandolin BO"], "BO"), true);
  assert.equal(textMatchesSearch(["AT3-310A2N"], "A2N"), true);
});
