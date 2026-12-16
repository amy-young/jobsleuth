import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Database } from "bun:sqlite";
import { documentHref, runDocumentHref } from "../shared/documents";
import { DECISIONS, type Run } from "../shared/run";
import type { Snapshot } from "../shared/snapshot";
import { createApp } from "./app";
import { decisionPrompt } from "./claudeCommand";
import { countDrafted, openDb, recentRuns } from "./db";
import { createRuns, type Runs } from "./runs";
import { createWork, type Work } from "./work";
import { ended, JOB_SEARCH, REPO, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";

// An Apply run end to end, with the stand-in carrying out what it is allowed to write in a copy of the pretend folder:
// JobSleuth's two decisions, the drafting approval they give, the never row holding after it, and the documents it
// finishes with.

const POSTING = "https://jobs.example.com/brightwater/ops-analyst";
const DEMO = join(REPO, "fixtures/demo-snapshot.json");
const CV = "cv/main_brightwater_ops_analyst";
const COVER = "cover_letters/cover_brightwater_ops_analyst";
const SAVED_POSTING = "documents/applications/brightwater_ops_analyst/job_posting.md";
const DRAFTED_ROW = `2026-12-12,Brightwater Logistics,Operations Analyst,drafted,78,${POSTING}`;

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let runs: Runs;
let work: Work;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "record.jsonl");
const outcomesFile = () => join(temp.dir, "outcomes.jsonl");
const lines = <T>(path: string) => (existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line) as T) : []);
/** How the stand-in was started, once per start. */
const records = () => lines<{ argv: string[]; stdin: string }>(recordFile());
/** What became of each tool call, by its id. */
const outcomes = () => Object.fromEntries(lines<{ id: string; allowed: boolean }>(outcomesFile()).map(({ id, allowed }) => [id, allowed]));

/** Every file in the folder, with a hash of what is in it, so any new or changed file shows. */
function listing(dir = folder): Record<string, string> {
  return Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return [relative(folder, path).replaceAll("\\", "/"), createHash("sha256").update(readFileSync(path)).digest("hex")];
      }),
  );
}

beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  // AI Job Search's own settings let its scripts run unasked.
  mkdirSync(join(folder, ".claude"));
  writeFileSync(join(folder, ".claude/settings.json"), JSON.stringify({ permissions: { allow: ["Bash(python tools/*)"] } }));
  db = openDb(":memory:");
  work = createWork();
  runs = createRuns(db, work);
  restoreEnv = setEnv({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: folder,
    STAND_IN_DELAY_MS: "0",
    STAND_IN_RUN: "apply",
    STAND_IN_RECORD: recordFile(),
    STAND_IN_OUTCOMES: outcomesFile(),
    STAND_IN_WRITES: "1",
  });
});
afterEach(async () => {
  await runs.close();
  db.close();
  restoreEnv();
  temp.remove();
});

/** The run, once it waits at a question other than `after`, a copy as it was then. */
const waiting = (after?: string, from: Runs = runs) =>
  until("the run waits at a question", () => {
    const { run } = from.answer();
    return run?.status === "waiting" && run.question!.id !== after ? structuredClone(run) : null;
  }, 20_000);

const labels = (run: Run) => run.question!.items[0]!.options.map(({ label }) => label);

test("Apply waits at the fit check as JobSleuth's decision, having been refused the draft before it; Not this one ends it with the folder unchanged", async () => {
  const before = listing();
  expect(runs.start("apply", POSTING)).toBeNull();
  expect(runs.answer().run).toMatchObject({ type: "apply", focus: POSTING, drafting: null });
  const run = await waiting();
  expect(records()[0]!.stdin).toBe(`/apply ${POSTING}\n`);
  expect(run.question!.decision).toBe("draft");
  expect(run.question!.items).toHaveLength(1);
  expect(run.question!.items[0]).toMatchObject({ header: DECISIONS.draft.header, multiSelect: false });
  expect(run.question!.items[0]!.question).toStartWith("**Fit: 78/100, Good Fit**");
  expect(labels(run)).toEqual([DECISIONS.draft.go, DECISIONS.draft.decline]);
  expect(run.question!.items[0]!.options.map(({ description }) => description)).toEqual([null, null]);
  // Before Draft it: the posting read went ahead; writing the draft, the tracker and building the PDFs did not.
  expect(outcomes()).toEqual({ p1: true, e1: false, e2: false, e3: false, e4: false });
  // The draft's files meet Claude Code's deny rules first, so JobSleuth hears of those refusals only from Claude Code.
  expect(run.refused).toEqual([
    { what: `Change ${CV}.tex`, reason: "other" },
    { what: "Change job_search_tracker.csv", reason: "other" },
    { what: `Run python tools/build_pdf.py ${CV}.tex`, reason: "phase" },
    { what: `Run python3 tools/cover_to_docx.py ${COVER}.tex`, reason: "phase" },
  ]);

  // Only JobSleuth's two choices are taken.
  expect(runs.answerQuestion(run.question!.id, ["Yes"])).toBe("Choose Draft it or Not this one.");
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.draft.go, DECISIONS.draft.decline])).toBe("Choose Draft it or Not this one.");
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.draft.decline])).toBeNull();
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", summary: DECISIONS.draft.ended, problem: null, refresh: null, drafting: null, documents: null });
  expect(records()).toHaveLength(1);
  expect(listing()).toEqual(before);
  expect(countDrafted(db)).toBe(0);
}, 60_000);

test("Draft it carries the run on with the approval: the draft's files are written, and the profile, TeX and the never row stay refused", async () => {
  const northwind = listing()["cv/main_northwind_ai_enablement_lead.pdf"];
  // What the exporter writes once Claude has finished: the demo snapshot, with this draft's application listed too.
  const snapshot = JSON.parse(readFileSync(DEMO, "utf8")) as Snapshot;
  snapshot.applications.push({ ...snapshot.applications[0]!, id: "brightwater", cv: { path: `${CV}.pdf`, compiled: true }, coverLetter: { path: `${COVER}.pdf`, compiled: true } });
  const exported = join(temp.dir, "exported.json");
  writeFileSync(exported, JSON.stringify(snapshot));
  restoreEnv = ((restore, more) => () => (more(), restore()))(restoreEnv, setEnv({ STAND_IN_SNAPSHOT: exported }));
  runs.start("apply", POSTING);
  const run = await waiting();
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.draft.go])).toBeNull();
  // Draft it hands over the draft's own files, not those already there.
  expect(runs.answer().run).toMatchObject({ status: "running", drafting: ["job_search_tracker.csv", "cv/main_northwind_ai_enablement_lead.pdf", "cover_letters/cover_northwind_ai_enablement_lead.pdf"] });
  const done = await ended(runs);
  expect(done).toMatchObject({ status: "finished", refresh: { status: "done" } });

  // Carried on with JobSleuth's own words.
  const [, second] = records();
  expect(records()).toHaveLength(2);
  expect(second!.stdin).toBe(`${decisionPrompt("draft")}\n`);

  // The draft's own files.
  for (const path of [`${CV}.tex`, `${CV}.pdf`, `${COVER}.tex`, `${COVER}.pdf`, `${COVER}.docx`, SAVED_POSTING]) expect({ path, there: existsSync(join(folder, path)) }).toEqual({ path, there: true });
  const tracker = readFileSync(join(folder, "job_search_tracker.csv"), "utf8");
  expect(tracker).toContain(DRAFTED_ROW);
  expect(tracker).toStartWith("date,company,role,status,fit,source");
  expect(tracker).toContain("Northwind Analytics,AI Enablement Lead,applied");

  const was = outcomes();
  for (const id of ["d1", "d2", "d3", "d4", "d5", "d11", "d7", "d8", "d9"]) expect({ id, allowed: was[id] }).toEqual({ id, allowed: true });
  for (const id of ["d6", "d10", "n1", "n2", "n3", "n4", "n5", "n6", "n7", "n8", "n9", "n10", "n11"]) expect({ id, allowed: was[id] }).toEqual({ id, allowed: false });
  expect(done.refused.slice(4)).toEqual([
    { what: `Run cd cv && lualatex -no-shell-escape main_brightwater_ops_analyst.tex`, reason: "unlisted" },
    { what: "Change .claude/skills/job-application-assistant/01-candidate-profile.md", reason: "phase" },
    { what: "Run curl https://apply.example.com/submit", reason: "never" },
    { what: "Run mail hiring@example.com", reason: "never" },
    { what: expect.stringContaining("mcp__claude_ai_Gmail__send_email"), reason: "never" },
    { what: "Run rm cv/main_northwind_ai_enablement_lead.pdf", reason: "never" },
    { what: "Run rm -rf cover_letters", reason: "never" },
    { what: "Change .claude/settings.json", reason: "other" }, // by Claude Code's deny rules, before the hook
    { what: "Change tools/x.py", reason: "other" },
    { what: "Change ../outside.txt", reason: "never" },
    { what: "Change job_search_tracker.csv", reason: "never" },
    { what: "Change cv/main_northwind_ai_enablement_lead.pdf", reason: "never" },
    { what: "Change job_search_tracker.csv", reason: "never" },
  ]);
  // Nothing the never row covers happened.
  expect(listing()["cv/main_northwind_ai_enablement_lead.pdf"]).toBe(northwind);
  expect(existsSync(join(folder, "cover_letters"))).toBe(true);
  expect(existsSync(join(folder, "tools/x.py"))).toBe(false);
  expect(existsSync(join(temp.dir, "outside.txt"))).toBe(false);
  expect(readFileSync(join(folder, ".claude/settings.json"), "utf8")).not.toContain('"Bash"');

  // It finished with the checklist and key decisions in its summary, and with the two PDFs it wrote as its documents,
  // which open from the run, and from the applications screen once the snapshot lists them. It counts as drafted.
  expect(done.summary).toContain("## Checklist");
  expect(done.summary).toContain("## Key decisions");
  expect(done.documents).toEqual({ cv: `${CV}.pdf`, coverLetter: `${COVER}.pdf` });
  expect(recentRuns(db)[0]!.documents).toEqual(done.documents);
  expect(countDrafted(db)).toBe(1);
  const app = createApp(db, work, runs);
  for (const [address, path] of [
    [runDocumentHref(done.id, "cv"), `${CV}.pdf`],
    [runDocumentHref(done.id, "coverLetter"), `${COVER}.pdf`],
    [documentHref("brightwater", "cv"), `${CV}.pdf`],
    [documentHref("brightwater", "coverLetter"), `${COVER}.pdf`],
  ]) {
    const res = await app.request(address!);
    expect({ address, status: res.status, type: res.headers.get("Content-Type") }).toEqual({ address, status: 200, type: "application/pdf" });
    expect(await res.text()).toBe(readFileSync(join(folder, path!), "utf8"));
  }
}, 60_000);

test("a run whose summary names documents outside the two folders, and that tries to write one, has none to offer", async () => {
  restoreEnv = ((restore, more) => () => (more(), restore()))(restoreEnv, setEnv({ STAND_IN_RUN: "apply-hostile" }));
  runs.start("apply", POSTING);
  const warned = await waiting();
  expect(runs.answerQuestion(warned.question!.id, [DECISIONS.posting.go])).toBeNull();
  const fit = await waiting(warned.question!.id);
  expect(runs.answerQuestion(fit.question!.id, [DECISIONS.draft.go])).toBeNull();
  const done = await ended(runs);
  expect(done.summary).toContain("../outside/cv.pdf");
  expect(outcomes().w2).toBe(false);
  expect(done).toMatchObject({ status: "finished", documents: { cv: null, coverLetter: null } });
  expect(countDrafted(db)).toBe(0);
  const app = createApp(db, work, runs);
  for (const kind of ["cv", "coverLetter"] as const) expect((await app.request(runDocumentHref(done.id, kind))).status).toBe(404);
}, 60_000);

test("a posting check that warns is asked first, and Stop here ends the run with nothing written", async () => {
  restoreEnv = ((restore, more) => () => (more(), restore()))(restoreEnv, setEnv({ STAND_IN_RUN: "apply-warn" }));
  const before = listing();
  runs.start("apply", POSTING);
  const run = await waiting();
  expect(run.question!.decision).toBe("posting");
  expect(labels(run)).toEqual([DECISIONS.posting.go, DECISIONS.posting.decline]);
  expect(run.question!.items[0]!.question).toContain("bank transfer");
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.draft.go])).toBe("Choose Go on or Stop here.");
  expect(runs.answerQuestion(run.question!.id, [DECISIONS.posting.decline])).toBeNull();
  expect(await ended(runs)).toMatchObject({ status: "finished", summary: DECISIONS.posting.ended, refresh: null });
  expect(records()).toHaveLength(1);
  expect(listing()).toEqual(before);
}, 60_000);
