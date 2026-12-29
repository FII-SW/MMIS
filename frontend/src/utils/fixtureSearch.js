/**
 * Fixture search that treats Keysight_3070_41, Keysight 41, and 41 as the same system.
 * A bare number matches that fixture number, or a serial or asset tag with that number.
 */

import { searchKey, tokenHitsHaystack } from "./searchText.js";

function trailingNumber(value) {
  const match = searchKey(value).match(/(\d+)$/);
  return match ? String(Number(match[1])) : "";
}

function numberTokens(value) {
  return searchKey(value)
    .split(" ")
    .filter((token) => /^\d+$/.test(token))
    .map((token) => String(Number(token)));
}

function fieldText(fixture) {
  return [
    fixture?.fixture_name,
    fixture?.asset_name,
    fixture?.asset_tag,
    fixture?.fixture_serial_number,
    fixture?.serial_number,
    fixture?.production_line,
    fixture?.test_area,
    fixture?.project_name,
    fixture?.category,
    fixture?.model,
    fixture?.description,
  ]
    .map(searchKey)
    .filter(Boolean)
    .join(" ");
}

function tokenMatches(fixture, haystack, token) {
  if (!/^\d+$/.test(token)) return tokenHitsHaystack(haystack, token);
  const number = String(Number(token));
  const name = fixture?.fixture_name || fixture?.asset_name || "";
  if (trailingNumber(name) === number) return true;
  const serial = String(fixture?.fixture_serial_number || fixture?.serial_number || "");
  const tag = String(fixture?.asset_tag || "");
  // One- and two-digit queries are fixture numbers. They also match a serial or tag token such as SN-3.
  if (token.length < 3) {
    return serial === token || tag === token || numberTokens(serial).includes(number) || numberTokens(tag).includes(number);
  }
  if (searchKey(name).split(" ").some((word) => word.includes(token))) return true;
  if (token.length < 4) {
    return serial === token || tag === token || numberTokens(serial).includes(number) || numberTokens(tag).includes(number);
  }
  if (numberTokens(haystack).includes(number)) return true;
  return serial.includes(token) || tag.includes(token);
}

export function fixtureMatchesSearch(fixture, query) {
  const q = searchKey(query);
  if (!q) return true;
  const haystack = fieldText(fixture);
  return q.split(" ").every((token) => tokenMatches(fixture, haystack, token));
}
