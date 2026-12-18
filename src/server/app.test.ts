import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createApp } from "./app";
import { readProfile } from "./profile";
import { placeProfile } from "./runTestHelpers";
import { openDb, recordEvent, saveRun, summarizeEvents } from "./db";
import { localDate } from "../shared/localDate";
import type { Run } from "../shared/run";
import { OFFERED_WHYS, WHY_WORDS_MAX } from "../shared/hidden";
import type { LoadedSnapshot } from "../shared/snapshot";
import { filterAndSortJobs, NO_FILTERS } from "../web/filterAndSortJobs";
import { noteWhy as noteWhyFromPage } from "../web/hiddenClient";
import { whyFromForm } from "../web/hiddenText";

let dir: string;
let db: Database;
// Some tests set SNAPSHOT_PATH or STALE_AFTER_DAYS; put back whatever the shell had.
const savedSnapshotPath = process.env.SNAPSHOT_PATH;
const savedStaleAfter = process.env.STALE_AFTER_DAYS;

const DEMO = join(import.meta.dir, "../../fixtures/demo-snapshot.json");
/** A POST as JobSleuth's own page sends it: the app's test requests go to http://localhost. */
const OWN_PAGE_POST = { method: "POST", headers: { Origin: "http://localhost" } };
const opens = () => summarizeEvents(db, "opened").count;

beforeEach(() => {
  delete process.env.SNAPSHOT_PATH;
  delete process.env.STALE_AFTER_DAYS;
  dir = mkdtempSync(join(tmpdir(), "app-test-"));
  db = openDb(join(dir, "app.db"));
});

afterEach(() => {
  delete process.env.JOB_SEARCH_DIR; // as src/testSetup.ts leaves it
  db.close(); // close before deleting: Windows refuses to delete an open file
  rmSync(dir, { recursive: true, force: true });
  if (savedSnapshotPath === undefined) delete process.env.SNAPSHOT_PATH;
  else process.env.SNAPSHOT_PATH = savedSnapshotPath;
  if (savedStaleAfter === undefined) delete process.env.STALE_AFTER_DAYS;
  else process.env.STALE_AFTER_DAYS = savedStaleAfter;
});

test("health answers ok", async () => {
  const res = await createApp(db).request("/health");
  expect(res.status).toBe(200);
  expect(await res.text()).toBe("ok");
});

test("a snapshot that cannot be used is a 500 naming the problem and path, and the server keeps serving", async () => {
  const app = createApp(db);
  const missing = join(dir, "missing.json");
  process.env.SNAPSHOT_PATH = missing;
  const res = await app.request("/api/snapshot");
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ problem: "Snapshot file not found.", path: missing });

  // Fixing the path needs no restart: the next request reads the file again.
  process.env.SNAPSHOT_PATH = join(import.meta.dir, "../../fixtures/demo-snapshot.json");
  const fixed = await app.request("/api/snapshot");
  expect(fixed.status).toBe(200);
  expect((await fixed.json()).source).toBe("own");
  expect((await app.request("/health")).status).toBe(200);
});

test("the snapshot answer carries the out-of-date threshold, and the raw value when it fell back", async () => {
  const app = createApp(db);
  const staleAfter = async () => (await (await app.request("/api/snapshot")).json()).staleAfter;
  expect(await staleAfter()).toEqual({ days: 14, invalid: null });
  process.env.STALE_AFTER_DAYS = "7";
  expect(await staleAfter()).toEqual({ days: 7, invalid: null });
  process.env.STALE_AFTER_DAYS = "abc";
  expect(await staleAfter()).toEqual({ days: 14, invalid: "abc" });
});

test("a snapshot with a required field of the wrong type is a 500 naming the field and path, and the server keeps serving", async () => {
  const app = createApp(db);
  const path = join(dir, "jobs-null.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(DEMO, "utf8")), jobs: null }));
  process.env.SNAPSHOT_PATH = path;
  const res = await app.request("/api/snapshot");
  expect(res.status).toBe(500);
  const body = await res.json();
  expect(body.problem).toContain("jobs");
  expect(body.path).toBe(path);
  expect(await (await app.request("/health")).text()).toBe("ok");
});

test("an open with the demo data records nothing", async () => {
  const res = await createApp(db).request("/api/opened", OWN_PAGE_POST);
  expect(res.status).toBe(204);
  expect(opens()).toBe(0);
});

test("each open with an own snapshot records one open", async () => {
  process.env.SNAPSHOT_PATH = DEMO;
  const app = createApp(db);
  expect((await app.request("/api/opened", OWN_PAGE_POST)).status).toBe(204);
  expect((await app.request("/api/opened", OWN_PAGE_POST)).status).toBe(204);
  expect(opens()).toBe(2);
});

test("an own snapshot that cannot be used records nothing", async () => {
  process.env.SNAPSHOT_PATH = join(dir, "missing.json");
  expect((await createApp(db).request("/api/opened", OWN_PAGE_POST)).status).toBe(204);
  expect(opens()).toBe(0);
});

test("a failed open write is logged", async () => {
  process.env.SNAPSHOT_PATH = DEMO;
  const noTable = new Database(":memory:");
  const logged = spyOn(console, "error").mockImplementation(() => {});
  try {
    const app = createApp(noTable);
    logged.mockClear(); // the runs' start-up sweep finds no table either; this is about the open
    const res = await app.request("/api/opened", OWN_PAGE_POST);
    expect(res.status).toBe(500);
    expect(logged).toHaveBeenCalled();
  } finally {
    logged.mockRestore();
    noTable.close();
  }
});

test("opens survive a restart", async () => {
  process.env.SNAPSHOT_PATH = DEMO;
  await createApp(db).request("/api/opened", OWN_PAGE_POST);
  db.close();
  db = openDb(join(dir, "app.db")); // afterEach closes this one
  expect(opens()).toBe(1);
});

/**
 * Runs `bun run stats` against a data folder and returns its lines.
 * bun test runs in UTC but a child process uses the machine's zone, so hand the
 * child this process's zone: its local dates then match `localDate` here.
 */
function stats(dataDir: string): string[] {
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const p = Bun.spawnSync(["bun", "scripts/stats.ts"], { env: { ...process.env, DATA_DIR: dataDir, TZ }, stdout: "pipe" });
  return p.stdout.toString().trim().split(/\r?\n/);
}

test("stats on a fresh clone prints zeros and none, and creates nothing", () => {
  const empty = join(dir, "fresh");
  expect(stats(empty)).toEqual([
    "days used (last 14): 0 of 14",
    "opens (last 14): 0",
    "last opened: none",
    "runs finished (last 14): 0",
    "applications drafted (last 14): 0",
  ]);
  expect(existsSync(empty)).toBe(false);
});

test("stats reads opens recorded by another process", () => {
  recordEvent(db, "opened");
  expect(stats(dir)).toEqual([
    "days used (last 14): 1 of 14",
    "opens (last 14): 1",
    `last opened: ${localDate(new Date())}`,
    "runs finished (last 14): 0",
    "applications drafted (last 14): 0",
  ]);
});

/** A run that ended now, as runs.ts saves it. */
const endedRun = (id: string, change: Partial<Run> = {}): Run => {
  const time = new Date().toISOString();
  return { id, type: "rank", focus: null, drafting: null, status: "finished", startedAt: time, endedAt: time, step: null, asks: [], refused: [], question: null, summary: null, problem: null, refresh: null, documents: null, suggestions: [], change: null, changes: null, waited: { ms: 0, since: null }, ...change };
};
const BOTH = { cv: "cv/main_northwind_ai_enablement_lead.pdf", coverLetter: "cover_letters/cover_northwind_ai_enablement_lead.pdf" };

test("stats counts the runs another process saved as finished, and only those", () => {
  for (const status of ["finished", "stopped", "failed"] as const) saveRun(db, endedRun(status, { status }));
  expect(stats(dir).slice(3)).toEqual(["runs finished (last 14): 1", "applications drafted (last 14): 0"]);
});

test("stats counts the Apply runs another process saved as finished with both a CV and a cover letter", () => {
  saveRun(db, endedRun("drafted", { type: "apply", documents: BOTH }));
  saveRun(db, endedRun("half", { type: "apply", documents: { cv: BOTH.cv, coverLetter: null } }));
  saveRun(db, endedRun("declined", { type: "apply" }));
  expect(stats(dir).slice(3)).toEqual(["runs finished (last 14): 3", "applications drafted (last 14): 1"]);
});

const JOB_SEARCH = join(import.meta.dir, "../../fixtures/job-search");
const NORTHWIND = "/api/applications/a2b4ca8da4ec3";
const LARKSPUR = "/api/applications/aca0d79efefc0";
/** The demo snapshot, with the pretend job-search folder holding Northwind's two documents. */
const useJobSearch = () => {
  process.env.JOB_SEARCH_DIR = JOB_SEARCH;
  process.env.SNAPSHOT_PATH = DEMO;
};

test("an application's CV and cover letter open as PDFs from the job-search folder", async () => {
  useJobSearch();
  const app = createApp(db);
  for (const [kind, file] of [["cv", "main_northwind_ai_enablement_lead.pdf"], ["coverLetter", "cover_northwind_ai_enablement_lead.pdf"]]) {
    const res = await app.request(`${NORTHWIND}/${kind}`, { headers: { "Sec-Fetch-Site": "same-origin" } });
    expect(res.status).toBe(200);
    expect(Object.fromEntries(["Content-Type", "Content-Disposition", "X-Content-Type-Options", "Cross-Origin-Resource-Policy", "Cache-Control", "Referrer-Policy"].map((name) => [name, res.headers.get(name)]))).toEqual({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${file}`,
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    expect((await res.text()).startsWith("%PDF-")).toBe(true);
  }
});

test("a document that can't be opened is one plain sentence, never a page", async () => {
  useJobSearch();
  const app = createApp(db);
  const said = async (path: string) => {
    const res = await app.request(path);
    expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    return { status: res.status, text: await res.text() };
  };
  expect(await said(`${LARKSPUR}/cv`)).toEqual({
    status: 404,
    text: "The CV this application lists isn't in your job-search folder (cv/main_larkspur_deployment_strategist.pdf).",
  });
  expect(await said(`${LARKSPUR}/coverLetter`)).toEqual({ status: 404, text: "This application has no cover letter listed." });
  expect(await said("/api/applications/nobody/cv")).toEqual({ status: 404, text: "That application isn't in the snapshot." });
  expect(await said(`${NORTHWIND}/notes`)).toEqual({ status: 404, text: "That isn't a kind of document." });

  process.env.SNAPSHOT_PATH = join(dir, "missing.json");
  expect(await said(`${NORTHWIND}/cv`)).toEqual({ status: 500, text: `Snapshot file not found. (${process.env.SNAPSHOT_PATH})` });
});

test("a run's CV and cover letter open as PDFs, checked again by the guard as they open", async () => {
  useJobSearch();
  saveRun(db, endedRun("drafted", { type: "apply", documents: BOTH }));
  saveRun(db, endedRun("half", { type: "apply", documents: { cv: BOTH.cv, coverLetter: null } }));
  saveRun(db, endedRun("outside", { type: "apply", documents: { cv: "../outside/cv.pdf", coverLetter: BOTH.cv } }));
  const app = createApp(db);
  const said = async (path: string) => {
    const res = await app.request(path);
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    return { status: res.status, type: res.headers.get("Content-Type"), start: (await res.text()).slice(0, 60) };
  };
  expect(await said("/api/runs/drafted/cv")).toEqual({ status: 200, type: "application/pdf", start: expect.stringMatching(/^%PDF-/) });
  expect(await said("/api/runs/drafted/coverLetter")).toEqual({ status: 200, type: "application/pdf", start: expect.stringMatching(/^%PDF-/) });
  expect(await said("/api/runs/half/coverLetter")).toEqual({ status: 404, type: "text/plain; charset=utf-8", start: "This run drafted no cover letter." });
  expect(await said("/api/runs/nobody/cv")).toEqual({ status: 404, type: "text/plain; charset=utf-8", start: "That run isn't in the history." });
  expect(await said("/api/runs/drafted/notes")).toEqual({ status: 404, type: "text/plain; charset=utf-8", start: "That isn't a kind of document." });
  // Saved outside the job-search folder, or in the other kind's folder: refused as the applications screen's are.
  expect((await said("/api/runs/outside/cv")).status).toBe(403);
  expect((await said("/api/runs/outside/coverLetter")).status).toBe(403);
});

test("with demo data, opening a run's document says why documents aren't available", async () => {
  saveRun(db, endedRun("drafted", { type: "apply", documents: BOTH }));
  const res = await createApp(db).request("/api/runs/drafted/cv");
  expect(res.status).toBe(409);
  expect(await res.text()).toStartWith("Documents open only from your own job-search folder.");
});

test("with demo data, opening a document says why documents aren't available", async () => {
  const res = await createApp(db).request(`${NORTHWIND}/cv`);
  expect(res.status).toBe(409);
  expect(res.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
  expect(await res.text()).toStartWith("Documents open only from your own job-search folder.");
});

test("a request another website started is refused, whatever it asks for; the page's own and the owner's are not", async () => {
  useJobSearch();
  const app = createApp(db);
  const asked = async (path: string, headers: Record<string, string>) => (await app.request(path, { headers })).status;
  const foreign: Record<string, string>[] = [{ "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" }, { Origin: "https://evil.example" }, { Origin: "http://localhost:8080" }, { Origin: "null" }];
  for (const headers of foreign) {
    expect({ headers, status: await asked(`${NORTHWIND}/cv`, headers) }).toEqual({ headers, status: 403 });
    expect(await asked("/api/snapshot", headers)).toBe(403);
    expect(await asked("/api/job-types", headers)).toBe(403);
    expect(await asked("/api/profile", headers)).toBe(403);
  }
  const own: Record<string, string>[] = [{ "Sec-Fetch-Site": "same-origin" }, { "Sec-Fetch-Site": "none" }, {}, { Origin: "http://localhost" }];
  for (const headers of own) {
    expect({ headers, status: await asked(`${NORTHWIND}/cv`, headers) }).toEqual({ headers, status: 200 });
    expect(await asked("/api/snapshot", headers)).toBe(200);
  }
  // A change from the page's own address but started by another site is refused too.
  expect((await app.request("/api/opened", { method: "POST", headers: { Origin: "http://localhost", "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
});

// Hiding a match and putting it back. Bluefin Robotics is untracked.
const BLUEFIN_JOB = "jd9f33823ec3e";
const OWN = { Origin: "http://localhost", "Content-Type": "application/json" };
const hide = (app: ReturnType<typeof createApp>, job: unknown, reason: unknown = "marked_closed", headers: Record<string, string> = OWN) =>
  app.request("/api/hidden", { method: "POST", headers, body: JSON.stringify({ job, reason }) });
const putBack = (app: ReturnType<typeof createApp>, job: string, headers: Record<string, string> = { Origin: "http://localhost" }) =>
  app.request(`/api/hidden/${job}`, { method: "DELETE", headers });
const rankOf = (answer: LoadedSnapshot, id: string) => filterAndSortJobs(answer.snapshot, NO_FILTERS).find(({ job }) => job.id === id)?.rank;

test("a hidden match leaves the snapshot answer, and Undo or Put back brings it back with its rank", async () => {
  const app = createApp(db);
  const get = async () => (await (await app.request("/api/snapshot")).json()) as LoadedSnapshot;
  const before = await get();
  expect(before.hidden).toEqual([]);
  expect(rankOf(before, BLUEFIN_JOB)).toBe(3);

  const hidden = await hide(app, BLUEFIN_JOB);
  expect(hidden.status).toBe(200);
  const answered = (await hidden.json()) as LoadedSnapshot;
  expect(answered).toEqual(await get());
  expect(rankOf(answered, BLUEFIN_JOB)).toBeUndefined();
  expect(answered.hidden).toEqual([{ job: before.snapshot.jobs.find((j) => j.id === BLUEFIN_JOB)!, reason: "marked_closed", hiddenAt: expect.any(String) }]);

  const back = await putBack(app, BLUEFIN_JOB);
  expect(back.status).toBe(200);
  expect(await back.json()).toEqual(before);
  expect(rankOf(await get(), BLUEFIN_JOB)).toBe(3);
});

test("a hidden match stays hidden after a restart", async () => {
  await hide(createApp(db), BLUEFIN_JOB);
  db.close();
  db = openDb(join(dir, "app.db")); // afterEach closes this one
  const answer = (await (await createApp(db).request("/api/snapshot")).json()) as LoadedSnapshot;
  expect(answer.hidden!.map(({ job }) => job.id)).toEqual([BLUEFIN_JOB]);
});

test("hiding refuses what isn't a match in the snapshot or a reason the page may give, and Put back what isn't hidden", async () => {
  const app = createApp(db);
  const said = async (res: Response | Promise<Response>) => {
    const r = await res;
    return { status: r.status, body: await r.json() };
  };
  expect(await said(hide(app, 7))).toEqual({ status: 400, body: { problem: "Name a match to hide." } });
  expect(await said(hide(app, BLUEFIN_JOB, "later_reason"))).toEqual({ status: 400, body: { problem: "That isn't a reason to hide a match." } });
  expect(await said(hide(app, "jnobody"))).toEqual({ status: 404, body: { problem: "That match isn't in the snapshot." } });
  expect(await said(putBack(app, BLUEFIN_JOB))).toEqual({ status: 404, body: { problem: "That job isn't hidden." } });
  process.env.SNAPSHOT_PATH = join(dir, "missing.json");
  expect((await hide(app, BLUEFIN_JOB)).status).toBe(500);
});

// Not for me, then what didn't work. Hiding, saving why and putting back leave everything else as the snapshot has it.
const noteWhy = (app: ReturnType<typeof createApp>, job: string, why: unknown, headers: Record<string, string> = OWN) =>
  app.request(`/api/hidden/${job}/why`, { method: "PUT", headers, body: JSON.stringify(why) });

test("what didn't work is kept with the hidden job, which Put back returns as it was, the applications untouched throughout", async () => {
  const app = createApp(db);
  const before = (await (await app.request("/api/snapshot")).json()) as LoadedSnapshot;
  await hide(app, BLUEFIN_JOB, "not_for_me");
  const said = await noteWhy(app, BLUEFIN_JOB, { choices: ["office_days", "pay_low"], words: "  Five days in the office.  " });
  expect(said.status).toBe(200);
  const answer = (await said.json()) as LoadedSnapshot;
  expect(answer.hidden).toEqual([{ job: before.snapshot.jobs.find((j) => j.id === BLUEFIN_JOB)!, reason: "not_for_me", hiddenAt: expect.any(String), why: { choices: ["office_days", "pay_low"], words: "Five days in the office." } }]);
  expect(answer.snapshot.applications).toEqual(before.snapshot.applications);
  const back = (await (await putBack(app, BLUEFIN_JOB)).json()) as LoadedSnapshot;
  expect(back).toEqual(before);
});

test("what didn't work keeps every choice checked, in the order sent, with or without words", async () => {
  const app = createApp(db);
  await hide(app, BLUEFIN_JOB, "not_for_me");
  const saved = async (why: unknown) => ((await (await noteWhy(app, BLUEFIN_JOB, why)).json()) as LoadedSnapshot).hidden![0]!.why;
  expect(await saved({ choices: ["company"] })).toEqual({ choices: ["company"], words: null });
  expect(await saved({ choices: ["seniority", "company", "role_kind"] })).toEqual({ choices: ["seniority", "company", "role_kind"], words: null });
  expect(await saved({ choices: [...OFFERED_WHYS], words: "All of it." })).toEqual({ choices: [...OFFERED_WHYS], words: "All of it." });
  expect(await saved({ words: "Just the commute." })).toEqual({ choices: [], words: "Just the commute." });
});

test("boxes checked with no words, as the page sends them, are saved; no boxes and no words are not", async () => {
  const app = createApp(db);
  await hide(app, BLUEFIN_JOB, "not_for_me");
  // The page's own path: the form read by whyFromForm, sent by the noteWhy client, with the Origin the browser adds.
  const page = async (url: string, init?: RequestInit) => app.request(url, { ...init, headers: { ...(init?.headers as Record<string, string>), Origin: "http://localhost" } });
  const form = new FormData();
  form.append("choices", "office_days");
  form.append("choices", "pay_low");
  form.append("words", "");
  const done = await noteWhyFromPage(BLUEFIN_JOB, whyFromForm(form)!, page);
  expect("answer" in done && done.answer.hidden![0]!.why).toEqual({ choices: ["office_days", "pay_low"], words: null });
  const none = await noteWhy(app, BLUEFIN_JOB, { choices: [], words: null });
  expect({ status: none.status, body: await none.json() }).toEqual({ status: 400, body: { problem: "Pick what didn't work, or say it in your own words." } });
});

test("what didn't work is refused unless it is a choice or words within the limit, on a job hidden as Not for me", async () => {
  const app = createApp(db);
  const said = async (res: Response | Promise<Response>) => {
    const r = await res;
    return { status: r.status, body: await r.json() };
  };
  await hide(app, BLUEFIN_JOB, "not_for_me");
  const refused = (problem: string) => ({ status: 400, body: { problem } });
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: ["later_choice"] }))).toEqual(refused("That isn't one of the choices."));
  // A key saved before the choices changed is read, never accepted again.
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: ["company", "location"] }))).toEqual(refused("That isn't one of the choices."));
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: [7] }))).toEqual(refused("That isn't one of the choices."));
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: ["pay_low", "company", "pay_low"] }))).toEqual(refused("Each choice can be checked only once."));
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: "pay_low" }))).toEqual(refused("Pick what didn't work from the choices."));
  expect(await said(noteWhy(app, BLUEFIN_JOB, { words: "x".repeat(WHY_WORDS_MAX + 1) }))).toEqual({ status: 400, body: { problem: `That's more than ${WHY_WORDS_MAX} characters.` } });
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: [], words: "   " }))).toEqual({ status: 400, body: { problem: "Pick what didn't work, or say it in your own words." } });
  expect(await said(noteWhy(app, BLUEFIN_JOB, { words: 7 }))).toEqual({ status: 400, body: { problem: "Say it in your own words, as text." } });
  expect((await noteWhy(app, BLUEFIN_JOB, { words: "x".repeat(WHY_WORDS_MAX) })).status).toBe(200);
  await putBack(app, BLUEFIN_JOB);
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: ["pay_low"] }))).toEqual({ status: 404, body: { problem: "That job isn't hidden as Not for me." } });
  await hide(app, BLUEFIN_JOB, "marked_closed");
  expect(await said(noteWhy(app, BLUEFIN_JOB, { choices: ["pay_low"] }))).toEqual({ status: 404, body: { problem: "That job isn't hidden as Not for me." } });
});

test("only JobSleuth's own page may say what didn't work", async () => {
  const app = createApp(db);
  await hide(app, BLUEFIN_JOB, "not_for_me");
  for (const headers of [{ "Content-Type": "application/json" }, { ...OWN, Origin: "https://evil.example" }, { ...OWN, "Sec-Fetch-Site": "cross-site" }]) {
    expect((await noteWhy(app, BLUEFIN_JOB, { choices: ["pay_low"] }, headers)).status).toBe(403);
  }
  const answer = (await (await app.request("/api/snapshot")).json()) as LoadedSnapshot;
  expect(answer.hidden![0]!.why).toBeUndefined();
  expect((await noteWhy(app, BLUEFIN_JOB, { choices: ["pay_low"] })).status).toBe(200);
});

test("only JobSleuth's own page may hide a match or put it back", async () => {
  const app = createApp(db);
  for (const headers of [{ "Content-Type": "application/json" }, { ...OWN, Origin: "https://evil.example" }, { ...OWN, "Sec-Fetch-Site": "cross-site" }]) {
    expect((await hide(app, BLUEFIN_JOB, "marked_closed", headers)).status).toBe(403);
  }
  expect((await hide(app, BLUEFIN_JOB)).status).toBe(200);
  const foreign: Record<string, string>[] = [{}, { Origin: "https://evil.example" }, { Origin: "http://localhost", "Sec-Fetch-Site": "cross-site" }];
  for (const headers of foreign) {
    expect((await putBack(app, BLUEFIN_JOB, headers)).status).toBe(403);
  }
  expect((await putBack(app, BLUEFIN_JOB)).status).toBe(200);
});

test("My profile is read from the job-search folder each time, and says what to do without one", async () => {
  const app = createApp(db);
  const ask = async () => (await app.request("/api/profile")).json();
  expect(await ask()).toEqual({ unavailable: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.", profile: null, payBehind: null });
  process.env.JOB_SEARCH_DIR = dir;
  placeProfile("full", dir);
  expect(await ask()).toEqual({ unavailable: null, profile: JSON.parse(JSON.stringify(readProfile(dir))), payBehind: null });
  writeFileSync(join(dir, "pay_targets.json"), '{"floor":1,"target":2,"optimum":3}');
  expect((await ask()).profile.pay).toMatchObject({ floor: 1, target: 2, optimum: 3 });
});
