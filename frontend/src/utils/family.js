/**
 * Item families ("Black fan") group part numbers. These helpers mirror backend/app/utils/item_families.py
 * so the form can warn about near-duplicates before the item is saved.
 */

export function cleanFamily(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
}

/** Case/whitespace-insensitive identity: "Black  Fan" === "black fan". */
export function familyKey(value) {
  return cleanFamily(value).toLowerCase();
}

function stem(token) {
  return token.length > 3 && token.endsWith("s") && !token.endsWith("ss") ? token.slice(0, -1) : token;
}

/** Ignores word order, case, punctuation and simple plurals: "fan black" ~ "Black fans" ~ "black-fan". */
export function similarityKey(value) {
  const tokens = (cleanFamily(value).toLowerCase().match(/[a-z0-9]+/g) || []).map(stem);
  return tokens.sort().join(" ");
}

/**
 * Compare what the person typed with the families that already exist.
 * Returns null when nothing needs attention, otherwise
 *  - { kind: "exact" }                          typed exactly an existing family
 *  - { kind: "case", name }                     same family, different capitalisation (saved as `name`)
 *  - { kind: "similar", name }                  probably the same family written differently
 *  - { kind: "new" }                            a brand-new family
 */
export function compareFamily(input, families = []) {
  const typed = cleanFamily(input);
  if (!typed) return null;
  if (families.includes(typed)) return { kind: "exact", name: typed };
  const sameKey = families.find((name) => familyKey(name) === familyKey(typed));
  if (sameKey) return { kind: "case", name: sameKey };
  const typedSim = similarityKey(typed);
  const similar = families.find((name) => similarityKey(name) === typedSim);
  if (similar) return { kind: "similar", name: similar };
  return { kind: "new" };
}
