import { expect, test } from "bun:test";
import { ascending, descending } from "./compare";

const sorted = <T extends number | string>(values: (T | null)[], by: (a: T | null, b: T | null) => number) =>
  [...values].sort(by);

test("descending puts the highest first and missing values last", () => {
  expect(sorted([3, null, 9, 1], descending)).toEqual([9, 3, 1, null]);
  expect(sorted(["2026-01-02", null, "2026-03-01"], descending)).toEqual(["2026-03-01", "2026-01-02", null]);
});

test("ascending puts the lowest first and missing values last", () => {
  expect(sorted([3, null, 9, 1], ascending)).toEqual([1, 3, 9, null]);
  expect(sorted(["2026-03-01", null, "2026-01-02"], ascending)).toEqual(["2026-01-02", "2026-03-01", null]);
});

test("equal and missing pairs compare as 0, so a stable sort keeps their order", () => {
  for (const compare of [ascending, descending]) {
    expect(compare(5, 5)).toBe(0);
    expect(compare(null, null)).toBe(0);
  }
  const items = [{ id: "a", v: 2 }, { id: "b", v: null }, { id: "c", v: 2 }, { id: "d", v: null }];
  expect([...items].sort((x, y) => ascending(x.v, y.v)).map((x) => x.id)).toEqual(["a", "c", "b", "d"]);
  expect([...items].sort((x, y) => descending(x.v, y.v)).map((x) => x.id)).toEqual(["a", "c", "b", "d"]);
});
