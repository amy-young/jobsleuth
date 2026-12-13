import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, cpSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { openDb, recentRuns } from "./db";
import { allEnd, freePort, isAlive, JOB_SEARCH, pidsIn, REPO, STAND_IN, tempDir, until } from "./runTestHelpers";

// Closing JobSleuth ends a run and everything it started, however JobSleuth was started and however it is closed.
// Closed on purpose, the run is saved as stopped; cut off by a kill, it is left for the next start to mark as
// interrupted (runs.test.ts). These start the real server as its own process and end only the process named: never a
// whole tree, which would end the run by itself and prove nothing.

let temp: ReturnType<typeof tempDir>;
let top: ReturnType<typeof Bun.spawn>;
/** Where the JobSleuth under test answers. */
let address: string;
const pidFile = () => join(temp.dir, "pids.json");

beforeEach(() => {
  temp = tempDir();
});
afterEach(async () => {
  top.kill("SIGKILL");
  await top.exited;
  temp.remove();
});

/**
 * Starts JobSleuth with this command and a run in it that never ends; gives the ids of the run's processes. `env` can
 * have the run hang elsewhere, such as in the exporter, which writes its `count` ids to `pids`.
 */
async function startWithRun(command: string[], cwd = REPO, env: Record<string, string> = {}, pids = pidFile(), count = 3): Promise<number[]> {
  const port = await freePort();
  address = `http://127.0.0.1:${port}`;
  top = Bun.spawn(command, {
    cwd,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(temp.dir, "data"), JOB_SEARCH_DIR: JOB_SEARCH, CLAUDE_PATH: STAND_IN, STAND_IN_RUN: "hang", STAND_IN_PIDS: pidFile(), ...env },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  await until("JobSleuth answers", () => fetch(`${address}/health`).then((res) => res.ok, () => false), 20_000);
  const started = await fetch(`${address}/api/run`, { method: "POST", headers: { Origin: address }, body: JSON.stringify({ type: "rank" }) });
  expect(started.status).toBe(202);
  const running = await pidsIn(pids);
  expect(running.map(isAlive)).toEqual(Array(count).fill(true));
  return running;
}

test("ending the server ends its run", async () => {
  const pids = await startWithRun([process.execPath, "src/server/main.ts"]);
  top.kill("SIGKILL");
  await allEnd(pids);
}, 60_000);

// Windows can't send another process a signal it can catch: Bun's kill there ends it outright. runs.test.ts closes
// through the same listener in its own process, on every system.
test.skipIf(process.platform === "win32")("closing the server stops its run, and it is saved as stopped", async () => {
  const pids = await startWithRun([process.execPath, "src/server/main.ts"]);
  top.kill("SIGTERM");
  expect(await top.exited).toBe(0);
  await allEnd(pids);
  const db = openDb(join(temp.dir, "data", "app.db"));
  try {
    expect(recentRuns(db)).toEqual([expect.objectContaining({ status: "stopped", problem: null, endedAt: expect.any(String) })]);
  } finally {
    db.close();
  }
}, 60_000);

test("ending the server while the snapshot refreshes ends the exporter", async () => {
  const exportPids = join(temp.dir, "export-pids.json");
  const env = { STAND_IN_RUN: "normal", STAND_IN_DELAY_MS: "0", STAND_IN_EXPORT: "hang", STAND_IN_EXPORT_PIDS: exportPids };
  const pids = await startWithRun([process.execPath, "src/server/main.ts"], REPO, env, exportPids, 1);
  top.kill("SIGKILL");
  await allEnd(pids);
}, 60_000);

test("ending `bun run dev` ends its run", async () => {
  // On Windows a hard kill of `bun run dev` leaves Vite behind. So here it runs under a process that adopts it all,
  // and ends that only once it has been shown that the run ended without it.
  const devPid = join(temp.dir, "dev-pid.json");
  const launcher = `
    import { adoptTree } from ${JSON.stringify(join(import.meta.dir, "processTree.ts"))};
    adoptTree();
    const dev = Bun.spawn([process.execPath, "run", "dev"], { stdout: "ignore", stderr: "ignore" });
    await Bun.write(${JSON.stringify(devPid)}, String(dev.pid));
    await Bun.sleep(60_000);`;
  const pids = await startWithRun([process.execPath, "-e", launcher]);
  process.kill(await Bun.file(devPid).json(), "SIGTERM");
  await allEnd(pids);
}, 60_000);

test("a source change, which restarts the development server, ends its run", async () => {
  // A copy, so that touching a file restarts nothing else.
  const copy = join(temp.dir, "app");
  for (const part of ["src", "fixtures", "schema", "package.json", "bunfig.toml"]) cpSync(join(REPO, part), join(copy, part), { recursive: true });
  symlinkSync(join(REPO, "node_modules"), join(copy, "node_modules"), "junction");
  const pids = await startWithRun([process.execPath, "--watch", "src/server/main.ts"], copy);
  appendFileSync(join(copy, "src/server/app.ts"), "\n");
  // The server holds the run, so a restarted one has none.
  await until("the restart", () => fetch(`${address}/api/run`).then(async (res) => (await res.json()).run === null, () => false));
  await allEnd(pids);
}, 60_000);

test("a question left waiting when JobSleuth is closed is still there when it starts again, and the answer finishes the run", async () => {
  const env = { ...process.env, DATA_DIR: join(temp.dir, "data"), JOB_SEARCH_DIR: JOB_SEARCH, CLAUDE_PATH: STAND_IN, STAND_IN_RUN: "question", STAND_IN_DELAY_MS: "0" };
  const serve = async () => {
    const port = await freePort();
    address = `http://127.0.0.1:${port}`;
    top = Bun.spawn([process.execPath, "src/server/main.ts"], { cwd: REPO, env: { ...env, PORT: String(port) }, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
    await until("JobSleuth answers", () => fetch(`${address}/health`).then((res) => res.ok, () => false), 20_000);
  };
  const run = async () => ((await (await fetch(`${address}/api/run`)).json()) as { run: { status: string; question: { id: string; items: { question: string }[] } | null; summary: string | null } }).run;
  await serve();
  expect((await fetch(`${address}/api/run`, { method: "POST", headers: { Origin: address }, body: JSON.stringify({ type: "rank" }) })).status).toBe(202);
  const asked = await until("the question", async () => ((await run()).status === "waiting" ? run() : null), 20_000);

  top.kill(); // a signal where there are signals; on Windows, ended outright
  await top.exited;
  await serve();
  const again = await run();
  expect(again).toMatchObject({ status: "waiting", question: asked.question });
  const answered = await fetch(`${address}/api/run/answer`, { method: "POST", headers: { Origin: address }, body: JSON.stringify({ id: asked.question!.id, answers: ["Yes"] }) });
  expect(answered.status).toBe(200);
  const done = await until("the run finishes", async () => ((await run()).status === "finished" ? run() : null), 20_000);
  expect(done.summary).toStartWith("Carried on with: The owner answered your question. “Rank remote roles first?”: Yes.");
}, 90_000);
