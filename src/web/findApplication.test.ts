import { expect, test } from "bun:test";
import type { Application } from "../shared/snapshot";
import { applicationForJob, jobForApplication, postingAddress } from "./findApplication";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const base = demo.applications[0]!;
const app = (id: string, change: Partial<Application>): Application => ({ ...base, id, ...change });
const POSTING = "https://jobs.example.com/acme/research-lead";
const forUrl = (url: string | null, apps: Application[]) => applicationForJob({ url }, apps)?.id ?? null;

test("the demo's Quillmark match and draft belong together by address, whatever the company is called", () => {
  const job = demo.jobs.find(({ company }) => company === "Quillmark")!;
  const found = applicationForJob(job, demo.applications)!;
  expect(found.bucket).toBe("Drafted");
  expect(found.company).not.toBe(job.company);
  expect(found.source).not.toBe(job.url); // a trailing slash apart
});

test("a fragment and a trailing slash are ignored on either side, and nothing else is", () => {
  const apps = [app("a", { source: POSTING })];
  expect(forUrl(POSTING, apps)).toBe("a");
  expect(forUrl(`${POSTING}/`, apps)).toBe("a");
  expect(forUrl(`${POSTING}#apply`, apps)).toBe("a");
  expect(forUrl(POSTING, [app("a", { source: `${POSTING}/#top` })])).toBe("a");
  // The URL parser's form: the scheme and host compare as written in any case.
  expect(forUrl("HTTPS://Jobs.Example.com/acme/research-lead", apps)).toBe("a");
  expect(forUrl(`${POSTING}?ref=board`, apps)).toBeNull();
  expect(forUrl(`${POSTING}?id=2`, [app("a", { source: `${POSTING}?id=1` })])).toBeNull();
  expect(forUrl(`${POSTING}?id=1`, [app("a", { source: `${POSTING}?id=1` })])).toBe("a");
  expect(forUrl(`${POSTING}-2`, apps)).toBeNull();
});

test("an application with no source, or an address that isn't http or https, matches nothing", () => {
  expect(forUrl(POSTING, [app("a", { source: null })])).toBeNull();
  expect(forUrl(null, [app("a", { source: null })])).toBeNull();
  for (const bad of ["javascript:alert(1)", "ftp://jobs.example.com/acme/research-lead", "/acme/research-lead", ""]) {
    expect(postingAddress(bad)).toBeNull();
    expect(forUrl(bad, [app("a", { source: bad })])).toBeNull();
  }
});

test("of several applications on one address, the latest date wins, then the first in snapshot order", () => {
  expect(forUrl(POSTING, [app("old", { source: POSTING, date: "2026-11-01" }), app("new", { source: `${POSTING}/`, date: "2026-11-09" })])).toBe("new");
  expect(forUrl(POSTING, [app("first", { source: POSTING, date: "2026-11-09" }), app("second", { source: POSTING, date: "2026-11-09" })])).toBe("first");
  expect(forUrl(POSTING, [app("undated", { source: POSTING, date: null }), app("dated", { source: POSTING, date: "2026-10-01" })])).toBe("dated");
  expect(forUrl(POSTING, [app("first", { source: POSTING, date: null }), app("second", { source: POSTING, date: null })])).toBe("first");
});

test("a job the exporter tracks by role but whose address no application holds has no application", () => {
  const job = { ...demo.jobs[0]!, tracked: "role" as const, url: "https://jobs.example.com/elsewhere/other-role" };
  expect(applicationForJob(job, demo.applications)).toBeNull();
});

test("an application's job is the same join read from the other side: the first job in snapshot order on its address, or none", () => {
  const paired = demo.applications.filter((one) => jobForApplication(one, demo.jobs) !== null);
  expect(paired.length).toBeGreaterThan(0);
  for (const one of paired) expect(applicationForJob(jobForApplication(one, demo.jobs)!, demo.applications)?.source).toBe(one.source);
  const job = demo.jobs.find(({ company }) => company === "Quillmark")!;
  expect(jobForApplication(applicationForJob(job, demo.applications)!, demo.jobs)).toBe(job); // a trailing slash apart
  const jobs = [{ ...job, id: "first", url: `${POSTING}#top` }, { ...job, id: "second", url: POSTING }];
  expect(jobForApplication({ source: `${POSTING}/` }, jobs)?.id).toBe("first");
  expect(jobForApplication({ source: `${POSTING}?id=1` }, jobs)).toBeNull();
  for (const source of [null, "javascript:alert(1)"]) expect(jobForApplication({ source }, [{ ...job, url: source }])).toBeNull();
});
