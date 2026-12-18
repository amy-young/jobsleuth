import { afterEach, beforeEach, expect, test } from "bun:test";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Database } from "bun:sqlite";
import { PAY_TARGETS, type PaySave } from "../shared/profile";
import { createApp } from "./app";
import { openDb } from "./db";
import { PAY_STALE } from "./paySave";
import { readProfile } from "./profile";
import { createRuns, type Runs } from "./runs";
import { ended, JOB_SEARCH, placeProfile, setEnv, STAND_IN, tempDir, until } from "./runTestHelpers";
import { createWork } from "./work";

// Saving pay over HTTP (PUT /api/profile/pay), on a temporary copy of the pretend folder: who may, and when.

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
const file = () => readFileSync(join(folder, PAY_TARGETS), "utf8");
const body = (pay: Partial<PaySave> = {}): PaySave => ({ floor: "90", target: "110", optimum: "130", version: readProfile(folder).pay.version!, ...pay });
const put = async (sent: unknown = body(), headers: Record<string, string> = OWN) => {
  const res = await app.request("/api/profile/pay", { method: "PUT", headers, body: JSON.stringify(sent) });
  return { status: res.status, said: (await res.json()) as Record<string, unknown> };
};
const now = () => JSON.parse(JSON.stringify(readProfile(folder)));

test("saved: the file holds the new figures, and the answer is the profile as it is now", async () => {
  const was = readProfile(folder).pay.version;
  const { status, said } = await put();
  expect(status).toBe(200);
  expect(said).toEqual({ unavailable: null, profile: now(), payBehind: null, saved: true, problem: null });
  expect(readProfile(folder).pay).toMatchObject({ floor: 90, target: 110, optimum: 130 });
  expect(readProfile(folder).pay.version).not.toBe(was);
});

test("only JobSleuth's own page may save", async () => {
  const was = file();
  for (const headers of [{ "Content-Type": "application/json" }, { ...OWN, Origin: "https://evil.example" }, { ...OWN, "Sec-Fetch-Site": "cross-site" }, { ...OWN, Origin: "null" }]) {
    expect((await put(body(), headers)).status).toBe(403);
  }
  expect(file()).toBe(was);
});

test("a wrong value, or a body that isn't the form's, is refused and nothing is saved", async () => {
  const was = file();
  expect(await put(body({ floor: "90.5" }))).toEqual({ status: 400, said: { unavailable: null, profile: now(), payBehind: null, saved: false, problem: "Use whole thousands, such as 90." } });
  expect((await put(body({ floor: "200" }))).said.problem).toBe("Minimum, target and ideal need to go from lowest to highest.");
  for (const sent of [null, {}, { ...body(), floor: 90 }, { ...body(), version: undefined }]) expect((await put(sent)).status).toBe(400);
  expect(file()).toBe(was);
});

test("a file changed since the page read it isn't overwritten: the answer shows what it holds now", async () => {
  const version = readProfile(folder).pay.version!;
  writeFileSync(join(folder, PAY_TARGETS), '{ "floor": 70, "target": 80, "optimum": 95 }\n');
  expect(await put(body({ version }))).toEqual({ status: 409, said: { unavailable: null, profile: now(), payBehind: null, saved: false, problem: PAY_STALE } });
  expect(file()).toBe('{ "floor": 70, "target": 80, "optimum": 95 }\n');
});

test("without a job-search folder (demo data) there is nothing to save to", async () => {
  delete process.env.JOB_SEARCH_DIR; // afterEach puts it back
  expect(await put({ floor: "90", target: "110", optimum: "130", version: "x" })).toEqual({ status: 400, said: { problem: "Set JOB_SEARCH_DIR to your AI Job Search folder to use this." } });
});

test("while a run is going, or waiting for an answer, nothing is saved, and it says why", async () => {
  const was = file();
  const start = () => app.request("/api/run", { method: "POST", headers: OWN, body: JSON.stringify({ type: "rank" }) });
  expect((await start()).status).toBe(202);
  await until("the run going", () => runs.answer().run?.status === "running");
  expect(await put()).toEqual({ status: 409, said: { unavailable: null, profile: now(), payBehind: null, saved: false, problem: "Score jobs is running. Save pay again once it has finished." } });
  expect((await app.request("/api/run/stop", { method: "POST", headers: OWN })).status).toBe(202);
  await ended(runs);

  process.env.STAND_IN_RUN = "question";
  expect((await start()).status).toBe(202);
  await until("the question", () => runs.answer().run?.question);
  expect((await put()).said.problem).toBe("Score jobs is waiting for your answer. Save pay again once it has finished.");
  expect(file()).toBe(was);
}, 30_000);
