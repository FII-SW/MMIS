import { useEffect, useState } from "react";
import API from "../api";
import { LINKED_APPS, buildLinkedApps } from "../config/linkedApps";

let cached = null; // links fetched once per page load
let inflight = null;

function fetchLinks() {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = API.get("/app-config/links")
      .then((res) => {
        cached = buildLinkedApps(res.data || {});
        return cached;
      })
      .catch(() => LINKED_APPS) // keep the built-in default; try again next page load
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

/** Launcher apps with the address configured by a Super Admin (falls back to the built-in default). */
export default function useLinkedApps() {
  const [apps, setApps] = useState(cached || LINKED_APPS);
  useEffect(() => {
    let alive = true;
    fetchLinks().then((list) => alive && setApps(list));
    return () => {
      alive = false;
    };
  }, []);
  return apps;
}
