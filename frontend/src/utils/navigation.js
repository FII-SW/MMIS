/**
 * Back-button helpers.
 *
 * Rule: Back returns to the screen the person came from.
 *  - When a link into a page passes `state.from` (see navigateFrom), Back goes there.
 *  - smartBack (list/report style pages): `from`, else one step back in history, else a default.
 *  - backToParent (pages that are one step of a wizard or detail view): `from`, else the page's fixed parent.
 *    It never uses history, so Back inside a wizard can't bounce between two steps.
 */

function validFrom(location) {
  const from = location?.state?.from;
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//")) return null;
  const here = `${location.pathname}${location.search || ""}`;
  return from === here ? null : from;
}

/**
 * Prefer the screen we came from; otherwise go one step back in history.
 * Pass `state: { from: location.pathname + location.search }` on forward navigations
 * when a specific parent is required.
 */
export function smartBack(navigate, location, fallback = "/dashboard") {
  const from = validFrom(location);
  if (from) {
    navigate(from);
    return;
  }
  if (typeof window !== "undefined" && window.history.length > 1) {
    navigate(-1);
    return;
  }
  navigate(fallback);
}

/** Back for detail / wizard pages: the screen we came from, otherwise the page's fixed parent. */
export function backToParent(navigate, location, parent) {
  navigate(validFrom(location) || parent);
}

/** Navigate forward while remembering the current screen for Back. */
export function navigateFrom(navigate, location, to, options = {}) {
  const from = `${location.pathname}${location.search || ""}`;
  navigate(to, { ...options, state: { ...(options.state || {}), from } });
}

/** `state` for <Link to=... state={linkFrom(location)}> */
export function linkFrom(location) {
  return { from: `${location.pathname}${location.search || ""}` };
}
