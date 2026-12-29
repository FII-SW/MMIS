import test from "node:test";
import assert from "node:assert/strict";
import { fixtureMatchesSearch } from "../src/utils/fixtureSearch.js";

const fixture41 = {
  fixture_name: "Keysight_3070_41",
  asset_tag: "GOOGLE",
  fixture_serial_number: "MY63380182",
  project_name: "Keysight",
  test_area: "3070",
};

test("Keysight 41 finds Keysight_3070_41", () => {
  assert.equal(fixtureMatchesSearch(fixture41, "Keysight 41"), true);
  assert.equal(fixtureMatchesSearch(fixture41, "41"), true);
  assert.equal(fixtureMatchesSearch(fixture41, "Keysight_3070_41"), true);
});

test("41 does not match Keysight 4 or Keysight 14", () => {
  assert.equal(fixtureMatchesSearch({ fixture_name: "Keysight_3070_04" }, "41"), false);
  assert.equal(fixtureMatchesSearch({ fixture_name: "Keysight_3070_14" }, "41"), false);
  assert.equal(fixtureMatchesSearch(fixture41, "4"), false);
});

test("serial and asset tag still match", () => {
  assert.equal(fixtureMatchesSearch(fixture41, "MY63380182"), true);
  assert.equal(fixtureMatchesSearch(fixture41, "GOOGLE"), true);
});

test("3070 still matches the Keysight name", () => {
  assert.equal(fixtureMatchesSearch(fixture41, "3070"), true);
});

test("Bondi and Athena names match spaced searches", () => {
  assert.equal(fixtureMatchesSearch({ fixture_name: "Bondi Beach_FBT_Mobo_288" }, "Bondi 288"), true);
  assert.equal(fixtureMatchesSearch({ fixture_name: "Bondi Beach_FBT_Mobo_288" }, "FBT Mobo 288"), true);
  assert.equal(fixtureMatchesSearch({ fixture_name: "Bondi Beach_FBT_Mobo_288" }, "99"), false);
  assert.equal(fixtureMatchesSearch({ fixture_name: "Athena_FBT_Mobo_2UP_01" }, "2UP 1"), true);
  assert.equal(fixtureMatchesSearch({ fixture_name: "Mandolin Beach_FBT_Mobo_BO_07" }, "BO 7"), true);
  assert.equal(fixtureMatchesSearch({ fixture_name: "Mandolin Beach_FBT_Mobo_07" }, "BO 7"), false);
  assert.equal(fixtureMatchesSearch({ fixture_name: "Zebra Beach_FBT_Mobo_001" }, "1"), true);
});

test("IC Programming names match partial model searches", () => {
  assert.equal(fixtureMatchesSearch({ fixture_name: "AT3-310A2" }, "AT3 310"), true);
  assert.equal(fixtureMatchesSearch({ fixture_name: "AT3-310A2N" }, "310A2N"), true);
  assert.equal(fixtureMatchesSearch({ fixture_name: "AT3-310A2" }, "310"), true);
});
