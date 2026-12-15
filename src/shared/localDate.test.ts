import { expect, test } from "bun:test";
import { daysBetween } from "./localDate";

test("days between two bare dates count whole calendar days, either way, across a month and daylight saving", () => {
  expect(daysBetween("2026-11-20", "2026-11-20")).toBe(0);
  expect(daysBetween("2026-10-31", "2026-11-01")).toBe(1);
  expect(daysBetween("2026-11-02", "2026-11-01")).toBe(-1);
  expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
  expect(daysBetween("soon", "2026-11-20")).toBeNaN();
});
