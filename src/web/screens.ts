import { useEffect, useState } from "react";

/** The screens a loaded snapshot has. Each has its own hash route; the match list is the one the app opens on. */
export type ScreenKey = "overview" | "jobs" | "applications" | "research" | "reports" | "runs";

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
  { key: "runs", hash: "#runs", name: "Runs" },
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
 * The screen the URL's hash names, followed on every hashchange, so the nav, a bookmark and the browser's back and
 * forward buttons all go through the same place. "jobs" outside a browser.
 */
export function useHashScreen(): ScreenKey {
  const [screen, setScreen] = useState<ScreenKey>(() => (typeof location === "undefined" ? "jobs" : screenFromHash(location.hash)));
  useEffect(() => {
    const follow = () => setScreen(screenFromHash(location.hash));
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  return screen;
}
