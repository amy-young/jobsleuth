import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { shown, snapshotIssues } from "./snapshotSchema";

const fixture = (name: string) => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures", name), "utf8"));

test("an integer field holding a decimal is the wrong type", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.targets.floor = 1.5;
  expect(snapshotIssues(snapshot)).toEqual(["targets.floor is the wrong type (expected integer, got number)"]);
});

test("a value under a schema for extra keys is checked against it", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.stats.buckets.Active = -1;
  snapshot.stats.byChannel.Referral = "many";
  expect(snapshotIssues(snapshot)).toEqual([
    'stats.buckets["Active"] is below the minimum of 0',
    'stats.byChannel["Referral"] is the wrong type (expected integer, got string)',
  ]);
});

test("a free key in a location is shown as escaped JSON text, capped", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.stats.bySector["\u202e" + "S".repeat(70)] = -1;
  // 60 characters of JSON text: the opening quote, the six characters of the escape, then 53 S's; then the ellipsis and closing quote.
  const key = String.raw`"\u202e` + "S".repeat(53) + '…"';
  const issues = snapshotIssues(snapshot);
  expect(issues).toEqual([`stats.bySector[${key}] is below the minimum of 0`]);
  expect(issues.join("; ")).not.toContain("\u202e");
});

test("a whole snapshot of the wrong type is named as such", () => {
  expect(snapshotIssues([])).toEqual(["the snapshot is the wrong type (expected object, got array)"]);
});

test("a long or hostile value outside an enum is shown as escaped JSON text, capped", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.targets.currency = "<script>alert(1)</script>\n" + "x".repeat(10_000);
  // 60 characters of JSON text: the opening quote, the markup, the escaped newline as backslash-n, then 32 x's.
  // The ellipsis and the closing quote come after the cap and do not count toward it.
  const found = String.raw`"<script>alert(1)</script>\n` + "x".repeat(32) + '…"';
  const issues = snapshotIssues(snapshot);
  expect(issues).toEqual([`targets.currency is not one of the allowed values (expected "USD", got ${found})`]);
  expect(issues[0]!.length).toBeLessThan(200);
  expect(issues[0]).not.toContain("\n");
});

test("a direction-control character in a value is shown escaped, so it can't turn the message backwards", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.targets.currency = "\u202eEUR";
  snapshot.jobs[0].tracked = "both";
  const issues = snapshotIssues(snapshot);
  expect(issues[0]).toBe(String.raw`targets.currency is not one of the allowed values (expected "USD", got "\u202eEUR")`);
  expect(issues.join("; ")).not.toContain("\u202e");
});

test("C1 control characters JSON leaves raw are shown as escapes, not acted on", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.targets.currency = "a\u0085b\u009bc";
  const issues = snapshotIssues(snapshot);
  expect(issues).toEqual([
    String.raw`targets.currency is not one of the allowed values (expected "USD", got "a\u0085b\u009bc")`,
  ]);
  expect(issues.join("; ")).not.toContain("\u0085");
  expect(issues.join("; ")).not.toContain("\u009b");
});

test("an escaped control character counts as its escaped text toward the cap", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.targets.currency = "\u0085" + "x".repeat(100);
  // 60 characters of JSON text: the opening quote, the six characters of the escape, then 53 x's.
  const found = String.raw`"\u0085` + "x".repeat(53) + '…"';
  expect(snapshotIssues(snapshot)).toEqual([`targets.currency is not one of the allowed values (expected "USD", got ${found})`]);
});

test("a cut that would land inside a \\uXXXX escape drops the whole escape", () => {
  // The opening quote and 55 A's make 56 characters; the six-character escape would pass the cap of 60.
  const cut = shown(`${"A".repeat(55)}\u202eB`);
  expect(cut).toBe(`"${"A".repeat(55)}…"`);
  expect(cut).not.toMatch(/\\u[0-9a-fA-F]{0,3}…/);
});

test("a whole escape that ends exactly at the cap is kept", () => {
  expect(shown(`${"A".repeat(53)}\u202eB`)).toBe(`"${"A".repeat(53)}\\u202e…"`);
});

test("a cut that would land inside a \\n or \\\" escape leaves no lone backslash before the ellipsis", () => {
  // The opening quote and 58 A's make 59 characters; a two-character escape would pass the cap of 60.
  for (const escaped of ["\n", '"']) {
    const cut = shown(`${"A".repeat(58)}${escaped}B`);
    expect(cut).toBe(`"${"A".repeat(58)}…"`);
    expect(cut).not.toMatch(/(^|[^\\])(\\\\)*\\…/);
  }
});

test("a non-string value cut off at the cap ends with the ellipsis and no closing quote", () => {
  expect(shown(Array(100).fill(1))).toBe(`[${"1,".repeat(29)}1…`);
});

test("a value outside a nullable enum lists null among the allowed values", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.jobs[0].tracked = "both";
  expect(snapshotIssues(snapshot)).toEqual([
    'jobs[0].tracked is not one of the allowed values (expected "role" or "company" or null, got "both")',
  ]);
});

test("a non-string value outside an enum is shown as JSON", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.targets.currency = 3;
  expect(snapshotIssues(snapshot)).toEqual(['targets.currency is not one of the allowed values (expected "USD", got 3)']);
});

test("each workArrangement value and an officeDays number or null are allowed", () => {
  const snapshot = fixture("demo-snapshot.json");
  ["remote", "hybrid", "onsite", "unstated"].forEach((value, i) => (snapshot.jobs[i].workArrangement = value));
  snapshot.jobs[1].officeDays = 0;
  snapshot.jobs[2].officeDays = 2.5;
  snapshot.jobs[3].officeDays = null;
  expect(snapshotIssues(snapshot)).toEqual([]);
});

test("the work-arrangement fixture, which the match list tests read, matches the schema", () => {
  expect(snapshotIssues(fixture("work-arrangement-snapshot.json"))).toEqual([]);
});

test("a job without workArrangement or officeDays, as older snapshots have, is fine", () => {
  const snapshot = fixture("demo-snapshot.json");
  expect("workArrangement" in snapshot.jobs[0] || "officeDays" in snapshot.jobs[0]).toBe(false);
  expect(snapshotIssues(snapshot)).toEqual([]);
});

test("a workArrangement outside its list is named by place", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.jobs[0].workArrangement = "office";
  expect(snapshotIssues(snapshot)).toEqual([
    'jobs[0].workArrangement is not one of the allowed values (expected "remote" or "hybrid" or "onsite" or "unstated", got "office")',
  ]);
});

test("the added-by fixture, a job the owner added, one Find jobs found and the rest without addedBy, matches the schema", () => {
  expect(snapshotIssues(fixture("added-by-snapshot.json"))).toEqual([]);
});

test("the add-job-applied fixture, the added job with its drafted application, matches the schema", () => {
  expect(snapshotIssues(fixture("add-job-applied-snapshot.json"))).toEqual([]);
});

test("an addedBy outside its list, or null, is named by place", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.jobs[0].addedBy = "me";
  expect(snapshotIssues(snapshot)).toEqual(['jobs[0].addedBy is not one of the allowed values (expected "candidate" or "find_jobs", got "me")']);
  snapshot.jobs[0].addedBy = null;
  expect(snapshotIssues(snapshot)).toEqual(['jobs[0].addedBy is not one of the allowed values (expected "candidate" or "find_jobs", got null)']);
});

test("the added-jobs fixture, added jobs ruled out by location and by language and one not scored, matches the schema at 1.1.0", () => {
  const snapshot = fixture("added-jobs-snapshot.json");
  expect(snapshot.schemaVersion).toBe("1.1.0");
  expect(snapshotIssues(snapshot)).toEqual([]);
  const jobs: Record<string, unknown>[] = snapshot.jobs;
  expect(new Set(jobs.map((job) => job.ruledOut))).toEqual(new Set(["location", "language", undefined]));
  expect(jobs.some((job) => job.addedBy === "candidate" && job.score === null && !("ruledOut" in job))).toBe(true);
});

test("the added-jobs fixture lists a skipped and an expired folder job the owner didn't add, and folderStatus isn't required", () => {
  const jobs: Record<string, unknown>[] = fixture("added-jobs-snapshot.json").jobs;
  const folder = jobs.filter((job) => "folderStatus" in job);
  expect(folder.map((job) => [job.folderStatus, job.addedBy === "candidate"])).toEqual([["skipped", false], ["expired", false]]);
  expect(fixture("demo-snapshot.json").jobs.some((job: Record<string, unknown>) => "folderStatus" in job)).toBe(false);
});

test("a folderStatus outside its list is named by place", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.jobs[0].folderStatus = "new";
  expect(snapshotIssues(snapshot)).toEqual(['jobs[0].folderStatus is not one of the allowed values (expected "skipped" or "expired", got "new")']);
});

test("ruledOut isn't required, and one outside its list is named by place", () => {
  const snapshot = fixture("demo-snapshot.json");
  expect(snapshot.jobs.some((job: Record<string, unknown>) => "ruledOut" in job)).toBe(false);
  snapshot.jobs[0].ruledOut = "elsewhere";
  expect(snapshotIssues(snapshot)).toEqual(['jobs[0].ruledOut is not one of the allowed values (expected "location" or "language", got "elsewhere")']);
});

test("a non-number or negative officeDays is named by place", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.jobs[0].officeDays = "3";
  snapshot.jobs[1].officeDays = -1;
  expect(snapshotIssues(snapshot)).toEqual([
    "jobs[0].officeDays is the wrong type (expected number or null, got string)",
    "jobs[1].officeDays is below the minimum of 0",
  ]);
});

test("the posting-check fixture matches the schema and has every value and a job without the field", () => {
  const snapshot = fixture("posting-check-snapshot.json");
  expect(snapshotIssues(snapshot)).toEqual([]);
  const jobs: Record<string, unknown>[] = snapshot.jobs;
  expect(new Set(jobs.map((job) => job.postingCheck))).toEqual(new Set(["clean", "flagged", "not_run", undefined]));
  expect(jobs.some((job) => !("postingCheck" in job))).toBe(true);
});

test("a postingCheck outside its list, or null, is named by place", () => {
  const snapshot = fixture("demo-snapshot.json");
  snapshot.jobs[0].postingCheck = "warning";
  snapshot.jobs[1].postingCheck = null;
  expect(snapshotIssues(snapshot)).toEqual([
    'jobs[0].postingCheck is not one of the allowed values (expected "clean" or "flagged" or "not_run", got "warning")',
    'jobs[1].postingCheck is not one of the allowed values (expected "clean" or "flagged" or "not_run", got null)',
  ]);
});

test("a job's fit score parts need all four, each a number from 0 to 100, decimals allowed", () => {
  const snapshot = fixture("demo-snapshot.json");
  expect(snapshotIssues(snapshot)).toEqual([]);
  const parts = { technical: 72.5, experience: 0, behavioral: 100, career: 64 };
  snapshot.jobs[3].scores = { ...parts };
  expect(snapshotIssues(snapshot)).toEqual([]);
  snapshot.jobs[3].scores = { technical: 101, experience: -1, behavioral: "80" };
  expect(snapshotIssues(snapshot)).toEqual([
    "jobs[3].scores.career is missing",
    "jobs[3].scores.technical is above the maximum of 100",
    "jobs[3].scores.experience is below the minimum of 0",
    "jobs[3].scores.behavioral is the wrong type (expected number, got string)",
  ]);
});
