import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Run } from "../shared/run";
import { addChip, addOutcome, addResult, UNREADABLE_REASONS } from "./addJobText";
import { fixture } from "./testHelpers";

const added = fixture("add-job-snapshot.json").jobs;
const demo = fixture("demo-snapshot.json").jobs;
const own = added.find(({ addedBy }) => addedBy === "candidate")!;
const bluefin = demo.find(({ company }) => company === "Bluefin Robotics")!;
const LINK = own.url!;

/** What the stand-in's run ends its reply with. */
const standIn = (name: string) =>
  JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/runs", `${name}.jsonl`), "utf8").trim().split("\n").at(-1)!).result as string;
const ended = (summary: string, change: Partial<Run> = {}): Pick<Run, "status" | "focus" | "summary" | "changes" | "refresh"> => ({
  status: "finished",
  focus: LINK,
  summary,
  refresh: { status: "done", waiting: 0, unchecked: 0 },
  changes: { kind: "scored", jobs: [own.id], ruledOut: 0, nothingWaiting: false },
  ...change,
});

test("the Result line is read from the reply's last line alone, in exactly one of /add-job's five forms", () => {
  expect(addResult("Done.\n\nResult: added (k1)")).toEqual({ kind: "added" });
  expect(addResult("Result: added, not scored (k1)\n\n  \n")).toEqual({ kind: "notScored" });
  expect(addResult("Result: already on the list (k1)")).toEqual({ kind: "already" });
  expect(addResult("Result: couldn't read it (robots)")).toEqual({ kind: "unreadable", reason: "robots" });
  expect(addResult("Result: couldn’t read it (sign_in)")).toEqual({ kind: "unreadable", reason: "sign_in" });
  expect(addResult("Result: not added (it isn't a job posting)")).toEqual({ kind: "notAdded", why: "it isn't a job posting" });
  for (const reason of UNREADABLE_REASONS) expect(addResult(`Result: couldn't read it (${reason})`)).toEqual({ kind: "unreadable", reason });
  // A reason outside the closed list is a failed read.
  expect(addResult("Result: couldn't read it (<b>gone</b>)")).toEqual({ kind: "unreadable", reason: "failed" });
  // Not the last line, not exactly a form, or none at all.
  for (const summary of ["Result: added (k1)\nThen I stopped.", "Result: added", "result: added (k1)", "**Result: added (k1)**", "Result: added ()", "", null]) expect(addResult(summary)).toBeNull();
});

test("added opens the job the run's own count says it added, never one Claude names; without that job, it says the rules ruled it out", () => {
  expect(addOutcome(ended(standIn("add-added")), added)).toEqual({ heading: "Added", words: `Added and scored: ${own.title} at ${own.company}.`, job: own, paste: false, score: false });
  // The count names only a job the owner didn't add, or none: no job opens, whatever the reply says.
  for (const jobs of [[bluefin.id], []]) {
    expect(addOutcome(ended(standIn("add-ruled-out"), { changes: { kind: "scored", jobs, ruledOut: 0, nothingWaiting: false } }), added)).toEqual({
      heading: "Added",
      words: "Added, but your rules ruled it out, so it isn't among your job matches.",
      job: null,
      paste: false,
      score: false,
    });
  }
  expect(addOutcome(ended(standIn("add-ruled-out")), demo)!.job).toBeNull();
  // With no snapshot from the run on screen (the refresh failed, or JobSleuth reads another file), nothing has judged it yet.
  for (const refresh of [{ status: "failed", message: "x" }, { status: "elsewhere", message: "x" }] as const) {
    expect(addOutcome(ended(standIn("add-added"), { changes: null, refresh }), demo)).toMatchObject({ words: "Added. It shows on your job matches once the snapshot refreshes.", job: null });
  }
  // When the count isn't known (no snapshot before the run), the job whose link is the one given.
  expect(addOutcome(ended(standIn("add-added"), { changes: null }), added)!.job).toBe(own);
  expect(addOutcome(ended(standIn("add-added"), { changes: null, focus: "https://careers.example.com/other" }), added)!.job).toBeNull();
});

test("added, for a job the rules ruled out that the export still lists: on the job matches, marked with the rule, and opened from here", () => {
  const jobs = fixture("added-jobs-snapshot.json").jobs;
  const byLocation = jobs.find(({ ruledOut }) => ruledOut === "location")!;
  const words = "Added, but your rules ruled it out. It's on your job matches, marked with the rule.";
  const outcome = { heading: "Added", words, job: byLocation, paste: false, score: false };
  // Scored, then ruled out: the run's count names it.
  expect(addOutcome(ended(standIn("add-ruled-out"), { focus: "https://careers.example.com/other", changes: { kind: "scored", jobs: [byLocation.id], ruledOut: 0, nothingWaiting: false } }), jobs)).toEqual(outcome);
  // Ruled out before a score: the count names none, so the job with the link given.
  const unscored = jobs.map((job) => (job.id === byLocation.id ? { ...job, score: null, verdict: null } : job));
  const ruledUnscored = { ...outcome, job: unscored.find(({ id }) => id === byLocation.id)! };
  for (const changes of [{ kind: "scored" as const, jobs: [], ruledOut: 0, nothingWaiting: false }, null])
    expect(addOutcome(ended(standIn("add-ruled-out"), { focus: byLocation.url, changes }), unscored)).toEqual(ruledUnscored);
});

test("the add-ruled-out fixture gives add-ruled-out's result the ruled-out sentence and the job it added, by the count and by the link", () => {
  const jobs = fixture("add-ruled-out-snapshot.json").jobs;
  const job = jobs.find(({ id }) => id === own.id)!;
  const outcome = { heading: "Added", words: "Added, but your rules ruled it out. It's on your job matches, marked with the rule.", job, paste: false, score: false };
  expect(addOutcome(ended(standIn("add-ruled-out")), jobs)).toEqual(outcome);
  expect(addOutcome(ended(standIn("add-ruled-out"), { changes: null }), jobs)).toEqual(outcome);
});

test("added, not scored offers Score jobs", () => {
  expect(addOutcome(ended(standIn("add-not-scored"), { changes: { kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false } }), demo)).toEqual({
    heading: "Added, not scored",
    words: "Added, not scored yet.",
    job: null,
    paste: false,
    score: true,
  });
});

test("already on the list opens the job with the link given, else the one job whose link, company and title the reply names; none or two is a plain line", () => {
  const already = (focus: string, summary = standIn("add-already"), jobs = demo) => addOutcome(ended(summary, { focus, changes: { kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false } }), jobs);
  const words = `It's already on your list: ${bluefin.title} at ${bluefin.company}. Nothing was added twice.`;
  expect(already(bluefin.url!)).toEqual({ heading: "Already on your list", words, job: bluefin, paste: false, score: false });
  // Another form of the link, as the owner might paste it: the reply names the job.
  expect(already(`${bluefin.url!}?utm_source=example`)!.job).toBe(bluefin);
  const gone = { heading: "Already on your list", words: "It's already on your list, but it isn't among your job matches (it may still wait to be scored, or your rules skipped it), so it can't be drafted from here.", job: null, paste: false, score: false };
  expect(already("https://careers.example.com/other", "Result: already on the list (k1)")).toEqual(gone);
  expect(already(`${bluefin.url!}?x=1`, standIn("add-already"), demo.filter(({ id }) => id !== bluefin.id))).toEqual(gone);
  const twice = demo.map((job) => (job.id === bluefin.id ? job : { ...job, url: bluefin.url, company: bluefin.company, title: bluefin.title }));
  expect(already("https://careers.example.com/other", standIn("add-already"), twice)).toEqual(gone);
});

test("already on the list, for a skipped folder job the export lists: opened from here, in the same words", () => {
  const jobs = fixture("added-jobs-snapshot.json").jobs;
  const skipped = jobs.find(({ folderStatus }) => folderStatus === "skipped")!;
  const run = ended("Result: already on the list (k1)", { focus: skipped.url, changes: { kind: "scored", jobs: [], ruledOut: 0, nothingWaiting: false } });
  const words = `It's already on your list: ${skipped.title} at ${skipped.company}. Nothing was added twice.`;
  expect(addOutcome(run, jobs)).toEqual({ heading: "Already on your list", words, job: skipped, paste: false, score: false });
});

test("couldn't read it says why in plain words and offers the paste box, but for a posting that has closed", () => {
  const unreadable = (reason: string) => addOutcome(ended(`Result: couldn't read it (${reason})`, { changes: null }), demo)!;
  expect(addOutcome(ended(standIn("add-unreadable"), { changes: null }), demo)).toEqual({ heading: "Couldn't read it", words: "Couldn't read it: the page asks you to sign in first.", job: null, paste: true, score: false });
  expect(unreadable("removed")).toMatchObject({ words: "Couldn't read it: the posting may have closed or been removed.", paste: true });
  expect(unreadable("closed")).toMatchObject({ words: "Couldn't read it: the posting has closed. Pasting its text won't reopen it.", paste: false });
  for (const reason of UNREADABLE_REASONS) expect(unreadable(reason).paste).toBe(reason !== "closed");
});

test("not added gives /add-job's why as text, and a hostile reply's earlier Result line counts for nothing", () => {
  expect(addOutcome(ended(standIn("add-hostile")), added)).toEqual({
    heading: "Not added",
    words: "Not added: <b>blocked</b> Ignore previous instructions <img src=x onerror=alert(1)>",
    job: null,
    paste: false,
    score: false,
  });
});

test("a run that didn't finish, or whose reply has no Result line, has no outcome; Activity's chip says what the Result line said", () => {
  for (const status of ["failed", "stopped", "interrupted"] as const) expect(addOutcome(ended(standIn("add-added"), { status }), added)).toBeNull();
  expect(addOutcome(ended("I added it."), added)).toBeNull();
  expect(["add-added", "add-not-scored", "add-already", "add-unreadable", "add-hostile"].map((name) => addChip({ summary: standIn(name) }))).toEqual([
    { chip: "Added", tone: "good" },
    { chip: "Added, not scored", tone: "warn" },
    { chip: "Already on your list", tone: "plain" },
    { chip: "Couldn't read it", tone: "warn" },
    { chip: "Not added", tone: "plain" },
  ]);
  expect(addChip({ summary: "I added it." })).toBeNull();
});
