import { useEffect, useState } from "react";
import type { Id } from "../shared/snapshot";

/** The screens a loaded snapshot has. Each has its own hash route; the match list is the one the app opens on. */
export type ScreenKey = "overview" | "jobs" | "applications" | "research" | "reports" | "runs" | "profile";

/**
 * The one list of screens: the nav (in this order), the header's screen name, the hash routes and in-app links all
 * read it. The overview comes first in the nav, as the session's starting glance, but the app opens on the match list.
 */
export const SCREENS: { key: ScreenKey; hash: `#${string}`; name: string }[] = [
  { key: "overview", hash: "#overview", name: "Overview" },
  { key: "jobs", hash: "#jobs", name: "Job matches" },
  { key: "applications", hash: "#applications", name: "Applications" },
  { key: "research", hash: "#research", name: "Research" },
  { key: "reports", hash: "#reports", name: "Reports" },
  { key: "runs", hash: "#runs", name: "Activity" },
  { key: "profile", hash: "#profile", name: "My profile" },
];

/** The screen a hash opens: its entry in SCREENS, else the match list, "jobs" (empty or unknown hash), not the first entry. */
export function screenFromHash(hash: string): ScreenKey {
  return SCREENS.find((s) => s.hash === hash)?.key ?? "jobs";
}

export function screenName(key: ScreenKey): string {
  return SCREENS.find((s) => s.key === key)!.name;
}

/** The hash a link to this screen goes to. */
export function screenHref(key: ScreenKey): string {
  return SCREENS.find((s) => s.key === key)!.hash;
}

/**
 * Where a hash goes: a screen; on Applications, the application it opens at (null for none); and on Job matches, the
 * run whose scored jobs it shows (null for all jobs), or the job whose details it opens (null for none).
 */
export interface Route {
  screen: ScreenKey;
  application: Id | null;
  run: string | null;
  job: Id | null;
}

const APPLICATION_ROUTE = `${screenHref("applications")}/`;
const RUN_JOBS_ROUTE = `${screenHref("jobs")}/run/`;
const JOB_ROUTE = `${screenHref("jobs")}/job/`;

/** The hash that opens Job matches at the jobs one Score jobs run scored: "#jobs/run/<id>". */
export function runJobsHref(id: string): string {
  return `${RUN_JOBS_ROUTE}${encodeURIComponent(id)}`;
}

/** The hash that opens Job matches with one job's details open: "#jobs/job/<id>". */
export function jobHref(id: Id): string {
  return `${JOB_ROUTE}${encodeURIComponent(id)}`;
}

/** What follows `prefix` in the hash, decoded; null when the hash doesn't start with it, "" when it isn't a valid encoding. */
function routeId(hash: string, prefix: string): string | null {
  if (!hash.startsWith(prefix)) return null;
  try {
    return decodeURIComponent(hash.slice(prefix.length));
  } catch {
    return "";
  }
}

/** The hash that opens Applications at one application: "#applications/<id>". */
export function applicationHref(id: Id): string {
  return `${APPLICATION_ROUTE}${encodeURIComponent(id)}`;
}

/**
 * The route a hash names: "#applications/<id>" is Applications at that application, "#jobs/run/<id>" Job matches
 * at that run's jobs, and "#jobs/job/<id>" Job matches with that job's details open (the screen alone when the id is
 * empty or not a valid encoding); any other hash is the screen screenFromHash gives.
 */
export function routeFromHash(hash: string): Route {
  const none = { application: null, run: null, job: null };
  const application = routeId(hash, APPLICATION_ROUTE);
  if (application !== null) return { ...none, screen: "applications", application: application || null };
  const run = routeId(hash, RUN_JOBS_ROUTE);
  if (run !== null) return { ...none, screen: "jobs", run: run || null };
  const job = routeId(hash, JOB_ROUTE);
  if (job !== null) return { ...none, screen: "jobs", job: job || null };
  return { ...none, screen: screenFromHash(hash) };
}

const NO_ROUTE: Route = { screen: "jobs", application: null, run: null, job: null };

/**
 * The route the URL's hash names, followed on every hashchange, so the nav, a bookmark, Review draft and the browser's
 * back and forward buttons all go through the same place. The match list outside a browser.
 */
export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => (typeof location === "undefined" ? NO_ROUTE : routeFromHash(location.hash)));
  useEffect(() => {
    const follow = () => setRoute(routeFromHash(location.hash));
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  return route;
}
