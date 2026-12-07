import { useEffect, useState } from "react";

/** The screens a loaded snapshot has. Each has its own hash route; the match list is the one the app opens on. */
export type ScreenKey = "jobs" | "applications" | "research" | "reports";

/** The one list of screens: the nav, the header's screen name and the hash routes all read it. */
export const SCREENS: { key: ScreenKey; hash: `#${string}`; name: string }[] = [
  { key: "jobs", hash: "#jobs", name: "Job matches" },
  { key: "applications", hash: "#applications", name: "Applications" },
  { key: "research", hash: "#research", name: "Research" },
  { key: "reports", hash: "#reports", name: "Reports" },
];

/** The screen a hash opens: its entry in SCREENS, else the match list (empty or unknown hash). */
export function screenFromHash(hash: string): ScreenKey {
  return SCREENS.find((s) => s.hash === hash)?.key ?? "jobs";
}

export function screenName(key: ScreenKey): string {
  return SCREENS.find((s) => s.key === key)!.name;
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
