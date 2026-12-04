import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Snapshot } from "../shared/snapshot";
import { LOCATION_FALLBACK, locationChip, locationFlagLabel, locationReason, placeText } from "./location";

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

test("only the first letter is capitalised, so acronyms survive", () => {
  expect(locationFlagLabel("EU only")).toBe("EU only");
});

test("an empty, unknown or missing category says Location flagged", () => {
  for (const category of ["", "   ", "unknown", "Unknown", "_", null, undefined]) {
    expect({ category, label: locationFlagLabel(category) }).toEqual({ category, label: LOCATION_FALLBACK });
  }
  expect(LOCATION_FALLBACK).toBe("Location flagged");
});

test("the verdict decides the chip; the flag only supplies the words", () => {
  const flag = { category: "heavy travel", reason: null };
  expect(locationChip({ locationVerdict: "PASS", locationFlag: null })).toEqual({ text: "Location OK", tone: "good" });
  expect(locationChip({ locationVerdict: "PASS", locationFlag: flag })).toEqual({ text: "Location OK", tone: "good" });
  expect(locationChip({ locationVerdict: "FLAG", locationFlag: flag })).toEqual({ text: "Heavy travel", tone: "check" });
  expect(locationChip({ locationVerdict: "FLAG", locationFlag: null })).toEqual({ text: "Location flagged", tone: "check" });
  expect(locationChip({ locationVerdict: null, locationFlag: null })).toEqual({ text: "Location not checked", tone: "none" });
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
