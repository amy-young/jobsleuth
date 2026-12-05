import { expect, test } from "bun:test";
import { formatSnapshotDate } from "./formatSnapshotDate";
import { snapshotAgeDays } from "./staleness";

// Ages are local calendar days. Auckland is ahead of UTC, so its midnight is still the day before in UTC;
// Los Angeles is behind, so its late evening is already the next day in UTC. A UTC count would be off by one in each.
const ZONES = ["Pacific/Auckland", "America/Los_Angeles"];

/** Runs `check` with the process in `zone`, then puts back the zone the shell had. */
function inZone(zone: string, check: () => void) {
  const saved = process.env.TZ;
  process.env.TZ = zone;
  try {
    check();
  } finally {
    if (saved === undefined) delete process.env.TZ;
    else process.env.TZ = saved;
  }
}

test("the age is whole local days, the same at midnight as late in the evening", () => {
  for (const zone of ZONES) {
    inZone(zone, () => {
      // Built after the zone is set: 5 December 2026, local time.
      const midnight = new Date(2026, 11, 5, 0, 0);
      const evening = new Date(2026, 11, 5, 23, 59);
      expect(midnight.toISOString().slice(0, 10)).not.toBe(evening.toISOString().slice(0, 10));
      expect(snapshotAgeDays("2026-11-20", midnight)).toBe(15);
      expect(snapshotAgeDays("2026-11-20", evening)).toBe(15);
    });
  }
});

test("the snapshot's day is shown as that day in every zone", () => {
  for (const zone of [...ZONES, "UTC"]) inZone(zone, () => expect(formatSnapshotDate("2026-11-20")).toBe("Nov 20, 2026"));
});

test("a today that is not a date has no age", () => {
  expect(snapshotAgeDays("not a date", new Date(2026, 11, 5))).toBeNaN();
});
