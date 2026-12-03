import { useEffect, useState } from "react";

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The one rule: the toggle's choice when there is one, otherwise the system setting. */
export function effectiveDark(override: boolean | null, systemDark: boolean): boolean {
  return override ?? systemDark;
}

/** What the toggle sets: the opposite of what shows now, held until the page reloads. */
export function nextOverride(override: boolean | null, systemDark: boolean): boolean {
  return !effectiveDark(override, systemDark);
}

/** Whether the system asks for dark. False outside a browser. */
export function systemPrefersDark(): boolean {
  return typeof matchMedia === "function" && matchMedia(DARK_QUERY).matches;
}

/** The theme tokens switch on `html.dark` (see jobsleuth.css). */
export function applyTheme(dark: boolean): void {
  document.documentElement.classList.toggle("dark", dark);
}

/** The current theme and a toggle that overrides the system setting for this page load. */
export function useTheme(): { dark: boolean; toggle: () => void } {
  const [override, setOverride] = useState<boolean | null>(null);
  const [system, setSystem] = useState(systemPrefersDark);
  const dark = effectiveDark(override, system);

  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia(DARK_QUERY);
    const onChange = (e: MediaQueryListEvent) => setSystem(e.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => applyTheme(dark), [dark]);

  return { dark, toggle: () => setOverride((current) => nextOverride(current, system)) };
}
