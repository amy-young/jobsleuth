import { afterEach, beforeEach, expect, test } from "bun:test";
import { appendFileSync, cpSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { allEnd, isAlive, JOB_SEARCH, pidsIn, REPO, STAND_IN, tempDir, until } from "./runTestHelpers";

// Closing JobSleuth ends a run and everything it started, however JobSleuth was started and however it is closed.
// These start the real server as its own process and end only the process named: never a whole tree, which would end
// the run by itself and prove nothing.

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

const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

/** Starts JobSleuth with this command and a run in it that never ends; gives the ids of the run's processes. */
async function startWithRun(command: string[], cwd = REPO): Promise<number[]> {
  const port = await freePort();
  address = `http://127.0.0.1:${port}`;
  top = Bun.spawn(command, {
    cwd,
    env: { ...process.env, PORT: String(port), DATA_DIR: join(temp.dir, "data"), JOB_SEARCH_DIR: JOB_SEARCH, CLAUDE_PATH: STAND_IN, STAND_IN_RUN: "hang", STAND_IN_PIDS: pidFile() },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  await until("JobSleuth answers", () => fetch(`${address}/health`).then((res) => res.ok, () => false), 20_000);
  const started = await fetch(`${address}/api/run`, { method: "POST", headers: { Origin: address }, body: JSON.stringify({ type: "rank" }) });
  expect(started.status).toBe(202);
  const pids = await pidsIn(pidFile());
  expect(pids.map(isAlive)).toEqual([true, true, true]);
  return pids;
}

const SERVER = [process.execPath, "src/server/main.ts"];

// On Windows either signal is a hard kill: there is no other kind.
test.each(["SIGTERM", "SIGKILL"] as const)("ending the server with %s ends its run", async (signal) => {
  const pids = await startWithRun(SERVER);
  top.kill(signal);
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
  for (const part of ["src", "fixtures", "schema", "package.json"]) cpSync(join(REPO, part), join(copy, part), { recursive: true });
  symlinkSync(join(REPO, "node_modules"), join(copy, "node_modules"), "junction");
  const pids = await startWithRun([process.execPath, "--watch", "src/server/main.ts"], copy);
  appendFileSync(join(copy, "src/server/app.ts"), "\n");
  // The server holds the run, so a restarted one has none.
  await until("the restart", () => fetch(`${address}/api/run`).then(async (res) => (await res.json()).run === null, () => false));
  await allEnd(pids);
}, 60_000);
