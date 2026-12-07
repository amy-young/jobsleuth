import { expect, test } from "bun:test";
import { loadSaved, save, type Store, storingSetter } from "./sessionState";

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

test("the setter stores what it sets, so it loads back after a reload, and passes it on to the state", () => {
  const store = mapStore();
  const set: string[] = [];
  storingSetter("k", (next: string) => void set.push(next), store)("kept");
  expect(loadSaved("k", parse, store)).toBe("kept");
  expect(set).toEqual(["kept"]);
});
