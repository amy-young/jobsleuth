import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Snapshot } from "../shared/snapshot";
import { arrangementOf, LOCATION_FALLBACK, LOCATION_PASS, locationChip, locationFlagLabel, locationReason, officeDaysText, placeText } from "./location";
import type { ChipTone } from "./pay";

const demo = JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/demo-snapshot.json"), "utf8")) as Snapshot;

test("every location flag category in the demo snapshot reads as plain English", () => {
  const expected: Record<string, string> = {
    "heavy travel": "Heavy travel",
    "office days unstated": "Office days unstated",
  };
  const categories = new Set(demo.jobs.flatMap((job) => (job.locationFlag ? [job.locationFlag.category] : [])));
  expect([...categories].sort()).toEqual(Object.keys(expected).sort());
  for (const [category, label] of Object.entries(expected)) expect(locationFlagLabel(category)).toBe(label);
});

test("a snake_case category reads with spaces", () => {
  expect(locationFlagLabel("onsite_4_plus_days")).toBe("Onsite 4 plus days");
});

test("a category of just location says to check the location, in lower case after a prefix", () => {
  for (const category of ["location", "Location", " LOCATION "]) expect(locationFlagLabel(category)).toBe("Check the location");
  const flag = { category: "location", reason: null };
  expect(locationChip({ locationVerdict: "FLAG", locationFlag: flag, workArrangement: "hybrid" }).text).toBe("Hybrid · check the location");
  expect(locationReason({ locationVerdict: "FLAG", locationFlag: flag })).toBe("Check the location");
  expect(locationFlagLabel("location unclear")).toBe("Location unclear");
});

test("only the first letter is capitalised, so acronyms survive", () => {
  expect(locationFlagLabel("EU only")).toBe("EU only");
});

test("an empty, unknown or missing category says Location flagged", () => {
  for (const category of ["", "   ", "unknown", "Unknown", "_", null, undefined]) {
    expect({ category, label: locationFlagLabel(category) }).toEqual({ category, label: LOCATION_FALLBACK });
  }
  expect(LOCATION_FALLBACK).toBe("Location flagged");
});

test("the chip says the arrangement, office days when stated and the fit; the verdict decides the tone", () => {
  const flag = { category: "heavy travel", reason: null };
  const unstatedFlag = { category: "office days unstated", reason: null };
  const cases: [Parameters<typeof locationChip>[0], string, ChipTone][] = [
    [{ locationVerdict: "PASS", locationFlag: null, workArrangement: "remote" }, "Remote · fits your location rules", "good"],
    [{ locationVerdict: "PASS", locationFlag: null, workArrangement: "hybrid", officeDays: 3 }, "Hybrid · 3 office days · fits your location rules", "good"],
    [{ locationVerdict: "PASS", locationFlag: null, workArrangement: "onsite", officeDays: 1 }, "In office · 1 office day · fits your location rules", "good"],
    [{ locationVerdict: "PASS", locationFlag: null, workArrangement: "unstated" }, "Fits your location rules", "good"],
    [{ locationVerdict: "PASS", locationFlag: flag }, "Fits your location rules", "good"],
    [{ locationVerdict: "FLAG", locationFlag: unstatedFlag, workArrangement: "hybrid", officeDays: null }, "Hybrid · office days unstated", "check"],
    [{ locationVerdict: "FLAG", locationFlag: { category: "EU only", reason: null }, workArrangement: "remote" }, "Remote · EU only", "check"],
    [{ locationVerdict: "FLAG", locationFlag: flag }, "Heavy travel", "check"],
    [{ locationVerdict: "FLAG", locationFlag: null }, "Location flagged", "check"],
    [{ locationVerdict: null, locationFlag: null }, "Location not checked", "none"],
    [{ locationVerdict: null, locationFlag: null, workArrangement: "onsite" }, "In office · location not checked", "none"],
  ];
  for (const [job, text, tone] of cases) expect({ job, chip: locationChip(job) }).toEqual({ job, chip: { text, tone } });
});

test("office days show from one up, as given; none, zero or a missing number leave them out", () => {
  expect(officeDaysText(1)).toBe("1 office day");
  expect(officeDaysText(2.5)).toBe("2.5 office days");
  for (const days of [0, 0.5, null, undefined, Number.NaN]) expect({ days, text: officeDaysText(days) }).toEqual({ days, text: null });
  expect(locationChip({ locationVerdict: "PASS", locationFlag: null, workArrangement: "hybrid", officeDays: 0 }).text).toBe("Hybrid · fits your location rules");
});

test("a job without the work arrangement field reads as unstated", () => {
  expect(arrangementOf({})).toBe("unstated");
  expect(arrangementOf({ workArrangement: "hybrid" })).toBe("hybrid");
});

test("a missing or blank location says Location not listed", () => {
  expect(placeText(null)).toBe("Location not listed");
  expect(placeText("  ")).toBe("Location not listed");
  expect(placeText("Seattle, WA")).toBe("Seattle, WA");
});

test("a flagged location gives its reason, or the category in words when the reason is missing or blank", () => {
  const flagged = (reason: string | null) => ({ locationVerdict: "FLAG" as const, locationFlag: { category: "onsite_4_plus_days", reason } });
  expect(locationReason(flagged("Four days a week in the office"))).toBe("Four days a week in the office");
  for (const reason of [null, "", "  "]) expect({ reason, shown: locationReason(flagged(reason)) }).toEqual({ reason, shown: "Onsite 4 plus days" });
  expect(locationReason({ locationVerdict: "FLAG", locationFlag: null })).toBe(LOCATION_FALLBACK);
});

test("a passed or unchecked location has no reason line", () => {
  const flag = { category: "heavy travel", reason: "Travel 40 percent" };
  expect(locationReason({ locationVerdict: "PASS", locationFlag: flag })).toBeNull();
  expect(locationReason({ locationVerdict: null, locationFlag: null })).toBeNull();
});

test("an added job a location rule ruled out reads as flagged by that rule, with its reason, though its verdict is null", () => {
  const ruled = (locationFlag: { category: string; reason: string | null } | null) => ({ locationVerdict: null, locationFlag, ruledOut: "location" as const, workArrangement: "onsite" as const });
  expect(locationChip(ruled({ category: "onsite_only", reason: "Five days in the office" }))).toEqual({ text: "In office · onsite only", tone: "check" });
  expect(locationReason(ruled({ category: "onsite_only", reason: "Five days in the office" }))).toBe("Five days in the office");
  expect(locationReason(ruled({ category: "onsite_only", reason: null }))).toBe("Onsite only");
  expect(locationChip(ruled(null))).toEqual({ text: "In office · location flagged", tone: "check" });
  expect(locationReason(ruled(null))).toBe(LOCATION_FALLBACK);
  // Ruled out by language, the location reads as its verdict says.
  expect(locationChip({ locationVerdict: "PASS", locationFlag: null, ruledOut: "language" }).text).toBe(LOCATION_PASS);
  expect(locationReason({ locationVerdict: "PASS", locationFlag: null, ruledOut: "language" })).toBeNull();
});
