import { useState } from "react";
import type { ScreenKey } from "./screens";

// State kept in this tab's sessionStorage, so it survives a reload but not a new tab.

export type Store = Pick<Storage, "getItem" | "setItem">;

/**
 * Where each screen's search box, sort and other choices are kept, by ScreenKey. A screen with a search or question box,
 * a sort or a choice of what to show (Activity's Show and Type) needs a key here; one without (research) has none.
 */
export const FILTER_KEYS = {
  jobs: "jobsleuth.filters.jobs",
  applications: "jobsleuth.filters.applications",
  reports: "jobsleuth.filters.reports",
  runs: "jobsleuth.filters.runs",
} satisfies Partial<Record<ScreenKey, string>>;

/** The tab's sessionStorage, or null where there is none (outside a browser) or reading it throws (storage blocked). */
function browserStore(): Store | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** The value stored under the key, read through `parse`; `parse(undefined)` when nothing usable is stored. Never throws. */
export function loadSaved<T>(key: string, parse: (value: unknown) => T, store = browserStore()): T {
  let value: unknown;
  try {
    const text = store?.getItem(key);
    value = text == null ? undefined : JSON.parse(text);
  } catch {
    value = undefined;
  }
  return parse(value);
}

/** Stores the value under the key. A failed write (storage full or blocked) is ignored: the page keeps working for this load. */
export function save(key: string, value: unknown, store = browserStore()): void {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing to do: the state still holds for this page load, it just will not survive a reload.
  }
}

/** A setter that stores the value under the key, then hands it to `setState`. */
export function storingSetter<T>(key: string, setState: (next: T) => void, store = browserStore()): (next: T) => void {
  return (next) => {
    save(key, next, store);
    setState(next);
  };
}

/**
 * Like useState, but created from what the tab stored under the key and stored again on every set. Writes happen in the
 * setter, not an effect, so only the person's own changes are stored, never the defaults on the first render.
 */
export function useSessionState<T>(key: string, parse: (value: unknown) => T): [T, (next: T) => void] {
  const [state, setState] = useState(() => loadSaved(key, parse));
  return [state, storingSetter(key, setState)];
}
