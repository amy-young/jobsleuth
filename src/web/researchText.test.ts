import { expect, test } from "bun:test";
import type { BenefitItem } from "../shared/snapshot";
import { daysText } from "./applicationText";
import { formatSnapshotDate } from "./formatSnapshotDate";
import {
  ALERT_REASONS,
  BASIS_LABELS,
  BENEFIT_ROWS,
  benefitValueText,
  comparedCompanies,
  missingAlerts,
  NOT_FOUND,
  openApplicationsText,
  researchAgeText,
} from "./researchText";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");

test("the comparison has one row per benefit item the snapshot carries, each with a label", () => {
  const items = demo.research.find((c) => c.benefits !== null)!.benefits!.items;
  expect(new Set<string>(BENEFIT_ROWS.map((r) => r.key))).toEqual(new Set(Object.keys(items)));
  for (const { label } of BENEFIT_ROWS) expect(label.trim()).not.toBe("");
});

test("every basis and every alert reason is worded, never shown as its code", () => {
  for (const labels of [BASIS_LABELS, ALERT_REASONS]) {
    for (const [code, label] of Object.entries(labels)) {
      expect(label).not.toBe(code);
      expect(label).not.toContain("_");
    }
  }
});

test("an empty or blank benefit value says Not found; any other value is shown as given", () => {
  const item = (value: string): BenefitItem => ({ value, basis: "unknown", url: null });
  expect(benefitValueText(item(""))).toBe(NOT_FOUND);
  expect(benefitValueText(item("   "))).toBe(NOT_FOUND);
  expect(benefitValueText(item(" <svg onload=alert(1)>"))).toBe(" <svg onload=alert(1)>");
});

test("the research age gives the fetch date and the snapshot's age in days, or says what is missing", () => {
  expect(researchAgeText("2026-10-01", 50)).toBe(`Fetched ${formatSnapshotDate("2026-10-01")} · ${daysText(50)} old`);
  expect(researchAgeText("2026-10-01", 1)).toBe(`Fetched ${formatSnapshotDate("2026-10-01")} · 1 day old`);
  expect(researchAgeText("2026-10-01", null)).toBe(`Fetched ${formatSnapshotDate("2026-10-01")}`);
  expect(researchAgeText(null, null)).toBe("Fetch date not in the snapshot");
});

test("open applications are named by role, a missing one by its id, and none says so", () => {
  const app = demo.applications[0]!;
  expect(openApplicationsText([app.id, "nosuchid00000"], demo.applications)).toBe(
    `Open applications: ${app.role}; Application not in this snapshot (nosuchid00000)`,
  );
  expect(openApplicationsText([], demo.applications)).toBe("No open applications");
});

test("the comparison compares the research entries with benefits, in snapshot order", () => {
  expect(comparedCompanies(demo.research).map((c) => c.company)).toEqual(demo.research.map((c) => c.company));
  const [first, ...rest] = demo.research;
  const without = [{ ...first!, benefits: null }, ...rest];
  expect(comparedCompanies(without).map((c) => c.company)).toEqual(rest.map((c) => c.company));
});

test("only missing alerts get a Not researched card", () => {
  const missing = missingAlerts(demo.researchAlerts);
  expect(missing.length).toBe(demo.researchAlerts.filter((a) => a.reason === "missing").length);
  expect(missing.length).toBeGreaterThan(0);
  expect(missing.every((a) => a.reason === "missing")).toBe(true);
});
