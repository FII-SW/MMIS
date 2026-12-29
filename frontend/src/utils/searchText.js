/** Search that ignores spaces, dashes, and underscores, and requires every word. */

export function searchKey(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function tokenHitsHaystack(haystack, token) {
  if (!token) return true;
  const words = String(haystack || "")
    .split(" ")
    .filter(Boolean);
  if (/^\d+$/.test(token)) {
    const number = String(Number(token));
    if (words.some((word) => /^\d+$/.test(word) && String(Number(word)) === number)) return true;
    return token.length >= 3 && words.some((word) => word.includes(token));
  }
  return words.some((word) => word.startsWith(token) || (token.length >= 3 && word.includes(token)));
}

export function textMatchesSearch(values, query) {
  const q = searchKey(query);
  if (!q) return true;
  const haystack = (Array.isArray(values) ? values : [values]).map(searchKey).filter(Boolean).join(" ");
  return q.split(" ").every((token) => tokenHitsHaystack(haystack, token));
}
