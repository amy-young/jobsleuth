import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { isGoing } from "../shared/run";
import { PAY_TARGETS } from "../shared/profile";
import { PROFILE_PART_FILES } from "./profile";
import { CANDIDATE_PROFILE, CLAUDE_MD, JOB_EVALUATION, SEARCH_QUERIES } from "./runPolicy";

import type { Runs } from "./runs";

// Shared by the run tests only; nothing in the app imports this.

export const REPO = join(import.meta.dir, "../..");
export const STAND_IN = join(REPO, "fixtures/stand-in-claude.ts");
export const JOB_SEARCH = join(REPO, "fixtures/job-search");

/** Sets environment variables (undefined unsets one) and returns what puts them back. */
export function setEnv(values: Record<string, string | undefined>): () => void {
  const saved = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const apply = (vars: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(vars)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  apply(values);
  return () => apply(saved);
}

/** A temporary folder, with what removes it. Windows can take a moment to let go of a process that has just ended. */
export function tempDir(): { dir: string; remove: () => void } {
  // Windows may give the folder by its short name (RUNNER~1), where `bun --watch` sees no changes.
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "jobsleuth-run-test-")));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) };
}

/** A port nothing is listening on. */
export const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });

/** Waits for the check to give something other than null, undefined or false, and returns it. */
export async function until<T>(what: string, check: () => T | Promise<T>, ms = 10_000): Promise<NonNullable<Exclude<T, false>>> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value !== null && value !== undefined && value !== false) return value as NonNullable<Exclude<T, false>>;
    if (Date.now() > deadline) throw new Error(`${what}: nothing after ${ms} ms`);
    await Bun.sleep(25);
  }
}

/**
 * The JSON lines a stand-in wrote to `path` (none when there's no file yet). Each line must parse. With `writing`, the
 * file may still be appended to, so text after the last newline is a line not finished yet and is left out; every
 * line that ends in a newline must still parse.
 */
export function jsonLines<T>(path: string, { writing = false } = {}): T[] {
  if (!existsSync(path)) return [];
  const text = readFileSync(path, "utf8");
  const complete = writing ? text.slice(0, text.lastIndexOf("\n") + 1) : text;
  return complete.split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as T);
}

/** The run, once it has ended. */
export const ended = (runs: Runs) =>
  until("the run ends", () => {
    const { run } = runs.answer();
    return run && !isGoing(run) ? run : null;
  });

/** The process ids the stand-in wrote to STAND_IN_PIDS, once it has written them all. */
export const pidsIn = (path: string) =>
  until("the stand-in writes its process ids", () => {
    try {
      return JSON.parse(readFileSync(path, "utf8")) as number[];
    } catch {
      return null;
    }
  }, 20_000);

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  if (process.platform !== "linux") return true;
  try {
    // A zombie has ended, and only waits to be collected.
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8"));
  } catch {
    return false;
  }
}

/** Waits for every one of these processes to end, within the 10 seconds Stop and closing JobSleuth are given. */
export const allEnd = (pids: number[]) => until(`processes ${pids.join(", ")} end`, () => !pids.some(isAlive));

/**
 * Copies one of fixtures/profile's folders (`full`, `blank`, `hostile`) into `folder`, each file at its real place in a
 * job-search folder. A file the fixture doesn't have is left out.
 */
export function placeProfile(name: string, folder: string): void {
  for (const at of [PAY_TARGETS, SEARCH_QUERIES, ...PROFILE_PART_FILES]) {
    const from = join(REPO, "fixtures/profile", name, at.split("/").at(-1)!);
    if (!existsSync(from)) continue;
    mkdirSync(dirname(join(folder, at)), { recursive: true });
    cpSync(from, join(folder, at));
  }
}

/**
 * Puts fixtures/pay's files at their places in `folder`: the four rule files that write pay, the pretend CLAUDE.md
 * (claude-instructions.md) among them, and pay_targets.json.
 */
export function placePayFiles(folder: string): void {
  const files = [["claude-instructions.md", CLAUDE_MD], ...[CANDIDATE_PROFILE, JOB_EVALUATION, SEARCH_QUERIES, PAY_TARGETS].map((to) => [to.split("/").at(-1)!, to])];
  for (const [from, to] of files) {
    mkdirSync(dirname(join(folder, to!)), { recursive: true });
    cpSync(join(REPO, "fixtures/pay", from!), join(folder, to!));
  }
}

/**
 * Puts the rules fixtures at their places in `folder` (fixtures/search-queries/rules.md and fixtures/job-evaluation/rules.md)
 * and the pretend CLAUDE.md (fixtures/claude-md/candidate-profile.md), never kept under that name in the repository.
 */
export function placeLocationFiles(folder: string): void {
  for (const [from, to] of [["search-queries/rules.md", SEARCH_QUERIES], ["job-evaluation/rules.md", JOB_EVALUATION], ["claude-md/candidate-profile.md", CLAUDE_MD]] as const) {
    mkdirSync(dirname(join(folder, to)), { recursive: true });
    cpSync(join(REPO, "fixtures", from), join(folder, to));
  }
}
