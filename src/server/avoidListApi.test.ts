import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import type { AvoidSave } from "../shared/profile";
import { AVOID_STALE } from "./avoidLists";
import { createApp } from "./app";
import { openDb } from "./db";
import { readProfile } from "./profile";
import { createRuns, type Runs } from "./runs";
import { SEARCH_QUERIES } from "./runPolicy";
import { ended, JOB_SEARCH, placeProfile, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";
import { createWork } from "./work";

// Adding and removing avoid-list entries over HTTP (PUT /api/profile/avoid), on a temporary copy of the pretend
// folder: who may, when, and what a body must be.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let db: Database;
let runs: Runs;
let app: ReturnType<typeof createApp>;
let restoreEnv: () => void;

beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  placeProfile("full", folder);
  db = openDb(":memory:");
  const work = createWork();
  runs = createRuns(db, work);
  app = createApp(db, work, runs);
  restoreEnv = setEnv({ CLAUDE_PATH: STAND_IN, JOB_SEARCH_DIR: folder, DATA_DIR: join(temp.dir, "data"), STAND_IN_RUN: "hang", STAND_IN_DELAY_MS: "0" });
});
afterEach(async () => {
  await runs.close();
  restoreEnv();
  db.close();
  temp.remove();
});

const OWN = { Origin: "http://localhost", "Content-Type": "application/json" };
const file = () => readFileSync(join(folder, SEARCH_QUERIES), "utf8");
const body = (more: Partial<AvoidSave> = { add: "Northgate Talent" }): AvoidSave => ({ list: "skip", version: readProfile(folder).skip.version!, ...more });
const put = async (sent: unknown = body(), headers: Record<string, string> = OWN) => {
  const res = await app.request("/api/profile/avoid", { method: "PUT", headers, body: JSON.stringify(sent) });
  return { status: res.status, said: (await res.json()) as Record<string, unknown> };
};
const now = () => JSON.parse(JSON.stringify(readProfile(folder)));

test("saved: the answer is the profile as it is now, the entry in it; and a Remove takes it out", async () => {
  const { status, said } = await put();
  expect(status).toBe(200);
  expect(said).toEqual({ unavailable: null, profile: now(), saved: true, problem: null });
  expect(readProfile(folder).skip.lines.map(({ text }) => text)).toContain("Northgate Talent");
  expect((await put(body({ remove: 2 }))).status).toBe(200);
  expect(readProfile(folder).skip.lines.map(({ text }) => text)).not.toContain("Northgate Talent");
});

test("only JobSleuth's own page may save", async () => {
  const was = file();
  for (const headers of [{ "Content-Type": "application/json" }, { ...OWN, Origin: "https://evil.example" }, { ...OWN, "Sec-Fetch-Site": "cross-site" }, { ...OWN, Origin: "null" }]) {
    expect((await put(body(), headers)).status).toBe(403);
  }
  expect(file()).toBe(was);
});

test("a refused entry answers with the profile and why; a body that isn't one change to one list is refused; nothing is saved", async () => {
  const was = file();
  expect(await put(body({ add: "# Heading" }))).toEqual({ status: 400, said: { unavailable: null, profile: now(), saved: false, problem: "An entry can't start with #." } });
  for (const sent of [
    null,
    {},
    { ...body(), remove: 0 },
    { list: "skip", version: body().version },
    body({ remove: -1 }),
    body({ remove: 1.5 }),
    body({ remove: "0" as unknown as number }),
    body({ add: 5 as unknown as string }),
    { ...body(), list: "locationFilter" },
    { ...body(), version: undefined },
  ]) {
    expect({ sent, status: (await put(sent)).status }).toEqual({ sent, status: 400 });
  }
  expect(file()).toBe(was);
});

test("a file changed since the page read it isn't overwritten: the answer shows what it holds now", async () => {
  const sent = body();
  const changed = file().replace("- Brightwater Recruiting\n", "");
  writeFileSync(join(folder, SEARCH_QUERIES), changed);
  expect(await put(sent)).toEqual({ status: 409, said: { unavailable: null, profile: now(), saved: false, problem: AVOID_STALE } });
  expect(file()).toBe(changed);
});

test("without a job-search folder (demo data) there is nothing to save to", async () => {
  delete process.env.JOB_SEARCH_DIR; // afterEach puts it back
  expect(await put({ list: "skip", version: "x", add: "Northgate Talent" })).toEqual({ status: 400, said: { problem: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this." } });
});

test("while a run is going, or waiting for an answer, nothing is saved, and it says why", async () => {
  const was = file();
  const start = () => app.request("/api/run", { method: "POST", headers: OWN, body: JSON.stringify({ type: "rank" }) });
  expect((await start()).status).toBe(202);
  await until("the run going", () => runs.answer().run?.status === "running");
  expect(await put()).toEqual({ status: 409, said: { unavailable: null, profile: now(), saved: false, problem: "Score jobs is running. Add or remove again once it has finished." } });
  expect((await app.request("/api/run/stop", { method: "POST", headers: OWN })).status).toBe(202);
  await ended(runs);

  process.env.STAND_IN_RUN = "question";
  expect((await start()).status).toBe(202);
  await until("the question", () => runs.answer().run?.question);
  expect((await put(body({ remove: 0 }))).said.problem).toBe("Score jobs is waiting for your answer. Add or remove again once it has finished.");
  expect(file()).toBe(was);
}, 30_000);
