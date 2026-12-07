import { expect, test } from "bun:test";
import { FILTER_KEYS, loadSaved, save, type Store } from "./sessionState";

const parse = (value: unknown) => (typeof value === "string" ? value : "default");
const mapStore = (entries: Record<string, string> = {}): Store => {
  const map = new Map(Object.entries(entries));
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => void map.set(key, value) };
};

test("a missing key or corrupt JSON loads the default", () => {
  expect(loadSaved("k", parse, mapStore())).toBe("default");
  expect(loadSaved("k", parse, mapStore({ k: "{not json" }))).toBe("default");
});

test("storage that throws on read or write is never an error", () => {
  const broken: Store = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("quota"); },
  };
  expect(loadSaved("k", parse, broken)).toBe("default");
  expect(() => save("k", "kept", broken)).not.toThrow();
});

test("a saved value loads back", () => {
  const store = mapStore();
  save("k", "kept", store);
  expect(loadSaved("k", parse, store)).toBe("kept");
});

test("with no sessionStorage, as outside a browser, the default loads", () => {
  expect(globalThis.sessionStorage).toBeUndefined();
  expect(loadSaved("k", parse)).toBe("default");
});

test("each screen's filters have their own key", () => {
  expect(FILTER_KEYS.jobs).not.toBe(FILTER_KEYS.applications);
});
