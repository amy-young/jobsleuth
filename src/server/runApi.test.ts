import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";
import { createServer } from "vite";
import { createApp } from "./app";
import { createRuns, type Runs } from "./runs";
import { JOB_SEARCH, pidsIn, REPO, setEnv, STAND_IN, tempDir } from "./runTestHelpers";

// Starting, stopping and reading a run over HTTP, and who may.

let temp: ReturnType<typeof tempDir>;
let db: Database;
let runs: Runs;
let app: ReturnType<typeof createApp>;
let restoreEnv: () => void;
const recordFile = () => join(temp.dir, "record.jsonl");

beforeEach(() => {
  temp = tempDir();
  db = new Database(":memory:");
  runs = createRuns();
  app = createApp(db, runs);
  restoreEnv = setEnv({
    CLAUDE_PATH: STAND_IN,
    JOB_SEARCH_DIR: JOB_SEARCH,
    STAND_IN_RUN: "hang",
    STAND_IN_PIDS: join(temp.dir, "pids.json"),
    STAND_IN_RECORD: recordFile(),
  });
});
afterEach(async () => {
  await runs.close();
  restoreEnv();
  db.close();
  temp.remove();
});

const OWN = { Origin: "http://localhost" };
const post = (path: string, body: unknown = undefined, headers: Record<string, string> = OWN) =>
  app.request(path, { method: "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) });
const startRank = (headers?: Record<string, string>) => post("/api/run", { type: "rank" }, headers);

test("of two runs started at once, one starts and the other is refused", async () => {
  const answers = await Promise.all([startRank(), startRank()]);
  expect(answers.map((res) => res.status).sort()).toEqual([202, 409]);
  expect(await answers.find((res) => res.status === 409)!.json()).toEqual({ problem: "Rank is running." });
  await pidsIn(join(temp.dir, "pids.json"));
  expect(readFileSync(recordFile(), "utf8").trim().split("\n").length).toBe(1);
}, 30_000);

test("the run outlives the page that started it: a fresh request finds the same one, and can stop it", async () => {
  const { run } = await (await startRank()).json();
  expect(run.status).toBe("running");
  expect(await (await app.request("/api/run")).json()).toMatchObject({ unavailable: null, run: { id: run.id, status: "running" } });
  const stopped = await post("/api/run/stop");
  expect(stopped.status).toBe(202);
  expect((await stopped.json()).run).toMatchObject({ id: run.id, status: "stopping" });
  await runs.close();
  expect((await (await app.request("/api/run")).json()).run).toMatchObject({ id: run.id, status: "stopped" });
}, 30_000);

test("only a known type of run starts, only when runs are available, and only a run that is going stops", async () => {
  for (const body of [{ type: "toString" }, { type: "/rank" }, {}, null, undefined]) expect((await post("/api/run", body)).status).toBe(400);
  expect((await post("/api/run/stop")).status).toBe(409);
  delete process.env.JOB_SEARCH_DIR; // afterEach puts it back
  expect((await startRank()).status).toBe(409);
  expect(runs.answer().run).toBeNull();
});

test("another website can't start or stop a run", async () => {
  const foreign: Record<string, string>[] = [{ Origin: "https://evil.example" }, {}, { Origin: "null" }, { Origin: "http://localhost:8080" }];
  for (const headers of foreign) expect((await startRank(headers)).status).toBe(403);
  expect(runs.answer().run).toBeNull();

  await startRank();
  for (const headers of foreign) expect((await post("/api/run/stop", undefined, headers)).status).toBe(403);
  expect(runs.answer().run!.status).toBe("running");
}, 30_000);

test("an API request addressed to anything but this computer is refused", async () => {
  const asked = async (path: string, host: string) => (await app.request(path, { headers: { Host: host } })).status;
  for (const host of ["evil.example", "localhost.evil.example", "192.168.1.2:3000", ""]) {
    expect({ host, status: await asked("/api/snapshot", host) }).toEqual({ host, status: 403 });
    expect(await asked("/api/run", host)).toBe(403);
  }
  // Its page agreeing with it makes no difference.
  expect((await startRank({ Host: "evil.example", Origin: "http://evil.example" })).status).toBe(403);
  for (const host of ["localhost:3000", "127.0.0.1:5173", "[::1]:3000", "localhost"]) expect(await asked("/api/run", host)).toBe(200);
  expect(existsSync(recordFile())).toBe(false);
});

test("in development, Vite passes the page's own address on, so its requests are accepted and a foreign one is not", async () => {
  const api = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: app.fetch });
  const restorePort = setEnv({ PORT: String(api.port) });
  const vite = await createServer({
    root: REPO,
    configFile: join(REPO, "vite.config.ts"),
    logLevel: "silent",
    cacheDir: join(temp.dir, "vite"),
    optimizeDeps: { noDiscovery: true, include: [] },
    // Port 0 would be read as unset, so leave it to find a free one above a number few things use.
    server: { port: 45173, hmr: false, watch: null },
  });
  try {
    await vite.listen();
    const { port } = vite.httpServer!.address() as { port: number };
    const stop = (headers: Record<string, string>) => fetch(`http://localhost:${port}/api/run/stop`, { method: "POST", headers });
    // 409: let in, and nothing is running.
    expect((await stop({ Origin: `http://localhost:${port}` })).status).toBe(409);
    expect((await stop({ Origin: "http://localhost:1" })).status).toBe(403);
    expect((await fetch(`http://localhost:${port}/api/run`, { headers: { Host: "evil.example" } })).status).toBe(403);
  } finally {
    await vite.close();
    await api.stop(true);
    restorePort();
  }
}, 30_000);
