import { expect, test } from "bun:test";
import type { Application } from "../shared/snapshot";
import {
  appFiltersFrom,
  type AppFilters,
  filterAndSortApplications,
  NO_APP_FILTERS,
  noApplicationsMatchText,
} from "./filterAndSortApplications";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const companies = (filters: Partial<AppFilters>, apps: readonly Application[] = demo.applications) =>
  filterAndSortApplications(apps, { ...NO_APP_FILTERS, ...filters }).map((app) => app.company);
const app = (company: string, over: Partial<Application> = {}): Application =>
  ({ ...demo.applications[0]!, id: company, company, ...over });

const BY_RECENT = ["Quillmark (Quillmark Studio)", "Cedar & Pine Research", "Northwind Analytics", "Larkspur Health AI", "Halcyon Data"];

test("with no search, the applications show most recent first", () => {
  expect(companies({})).toEqual(BY_RECENT);
  expect(companies({}, [...demo.applications].reverse())).toEqual(BY_RECENT);
});

test("deadline soonest puts the earliest deadline first and applications with none after, in snapshot order", () => {
  expect(companies({ sort: "deadline" })).toEqual([
    "Quillmark (Quillmark Studio)", "Northwind Analytics", "Larkspur Health AI", "Cedar & Pine Research", "Halcyon Data",
  ]);
  const apps = [app("none"), app("late", { deadline: "2026-12-20" }), app("soon", { deadline: "2026-12-08" })];
  expect(companies({ sort: "deadline" }, apps)).toEqual(["soon", "late", "none"]);
});

test("reviewed fit puts the highest fit first", () => {
  expect(filterAndSortApplications(demo.applications, { ...NO_APP_FILTERS, sort: "fit" }).map((a) => a.fit)).toEqual([82, 76, 71, 68, 64]);
});

test("a missing date or fit sorts last, and ties keep snapshot order", () => {
  const apps = [app("undated", { date: null, fit: null }), app("first", { date: "2026-11-01", fit: 70 }), app("second", { date: "2026-11-01", fit: 70 })];
  expect(companies({ sort: "recent" }, apps)).toEqual(["first", "second", "undated"]);
  expect(companies({ sort: "fit" }, apps)).toEqual(["first", "second", "undated"]);
});

test("search matches the company or role, ignoring case and outer spaces", () => {
  expect(companies({ query: "  QUILLMARK " })).toEqual(["Quillmark (Quillmark Studio)"]);
  expect(companies({ query: "strategist" })).toEqual(["Larkspur Health AI"]);
  expect(companies({ query: "ai" })).toEqual(["Quillmark (Quillmark Studio)", "Northwind Analytics", "Larkspur Health AI"]);
  expect(companies({ query: "   " })).toEqual(BY_RECENT);
  expect(companies({ query: "no such text anywhere" })).toEqual([]);
});

test("search and sort work together", () => {
  expect(companies({ query: "ai", sort: "fit" })).toEqual(["Northwind Analytics", "Larkspur Health AI", "Quillmark (Quillmark Studio)"]);
});

test("markup in a query matches markup in the text as plain text", () => {
  const hostile = fixture("hostile-snapshot.json").applications;
  expect(companies({ query: "<svg onload" }, hostile)).toEqual([
    "Northwind Analytics <iframe src=javascript:alert(1)></iframe>",
    "Larkspur Health AI <svg onload=alert(1)>",
  ]);
});

test("the no-match text names the search", () => {
  expect(noApplicationsMatchText({ query: "  zebra ", sort: "fit" })).toBe("No applications for “zebra”.");
});

test("a stored value that is not an object gives the default applications filters", () => {
  for (const value of [undefined, null, "deadline", 3, ["fit"]]) expect(appFiltersFrom(value)).toEqual(NO_APP_FILTERS);
});

test("stored applications filters keep each valid field and put back the default for each one that is not", () => {
  const kept: AppFilters = { query: "quill", sort: "deadline" };
  expect(appFiltersFrom(kept)).toEqual(kept);
  expect(appFiltersFrom({ ...kept, sort: "salary" })).toEqual({ ...kept, sort: "recent" });
  expect(appFiltersFrom({ ...kept, sort: 2 })).toEqual({ ...kept, sort: "recent" });
  expect(appFiltersFrom({ ...kept, query: null })).toEqual({ ...kept, query: "" });
});

test("the application the screen was opened at stays whatever the search, in its sorted place", () => {
  const draft = demo.applications.find(({ bucket }) => bucket === "Drafted")!;
  const kept = filterAndSortApplications(demo.applications, { query: "northwind", sort: "recent" }, draft.id);
  expect(kept.map(({ company }) => company).sort()).toEqual(["Northwind Analytics", draft.company].sort());
  expect(filterAndSortApplications(demo.applications, { query: "zebra", sort: "recent" }, draft.id)).toEqual([draft]);
  expect(filterAndSortApplications(demo.applications, { query: "zebra", sort: "recent" }, "no-such-id")).toEqual([]);
});
