import { expect, test } from "bun:test";
import { daysBetween } from "./localDate";

test("days between two bare dates count whole calendar days, either way, across a month and a year", () => {
  expect(daysBetween("2026-11-20", "2026-11-20")).toBe(0);
  expect(daysBetween("2026-10-31", "2026-11-01")).toBe(1);
  expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  expect(daysBetween("2026-11-02", "2026-11-01")).toBe(-1);
  expect(daysBetween("soon", "2026-11-20")).toBeNaN();
});

test("a daylight saving change does not shift the count", () => {
  // bun test runs in UTC, so the zone is set here: in Los Angeles, 2026-03-08 is 23 hours long.
  const saved = process.env.TZ;
  process.env.TZ = "America/Los_Angeles";
  try {
    expect(new Date(2026, 2, 9).getTime() - new Date(2026, 2, 7).getTime()).toBeLessThan(2 * 86_400_000);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2);
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
});
