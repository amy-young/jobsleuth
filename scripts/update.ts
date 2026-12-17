// `bun run update`: gets the newest JobSleuth and the newest job-search folder, keeping the owner's profile, then
// starts JobSleuth. `bun run update --undo` goes back to the versions before the last update. Both copy the
// job-search folder and JobSleuth's own data to a dated folder first.
//
// `/setup` writes the profile into files Git tracks, so a plain `git pull` there refuses as soon as an update touches
// one of them. `moveFolder` works out the combined files first, without touching the folder, and changes nothing when
// the two can't be combined.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { CLOSING_SIGNALS } from "../src/server/closing";
import { dataDir } from "../src/server/db";

type Versions = { app: string; folder: string };
/** What a backup says about itself: the versions before, and after (null until the update or undo has ended). */
type Note = { kind: "update" | "undo"; before: Versions; after: Versions | null };
const NOTE = "versions.json";

export type Paths = { app: string; folder: string; data: string; backups: string };
export type Steps = {
  /** Installs what the app needs and builds its screens; false when either failed. */
  build: (app: string) => boolean;
  say: (line: string) => void;
};
/** `updated` and `same` can start JobSleuth; `partly` too, with the app new and the job-search folder as it was. */
export type Outcome = "updated" | "same" | "partly" | "stopped";

/** Runs Git in a folder. The name is only for the temporary commit `moveFolder` compares with; it is never kept. */
function git(folder: string, ...args: string[]): { ok: boolean; code: number; out: string } {
  const settings = ["-c", "user.name=JobSleuth", "-c", "user.email=jobsleuth@localhost", "-c", "core.safecrlf=false"];
  const done = Bun.spawnSync(["git", ...settings, ...args], { cwd: folder, stdout: "pipe", stderr: "pipe", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  return { ok: done.exitCode === 0, code: done.exitCode, out: done.stdout.toString().trim() };
}

const version = (folder: string, name = "HEAD") => git(folder, "rev-parse", "--verify", `${name}^{commit}`).out;
/** True when `folder` is the top of its own Git folder, so nothing here ever acts on a folder around it. */
const isClone = (folder: string) => existsSync(join(folder, ".git")) && version(folder) !== "";

/**
 * Takes the job-search folder from version `from` (its current one) to `to`, carrying over every change the owner has
 * made to its files. The combined files are worked out first, inside Git; only a clean result is written, and only to
 * files that differ. Files Git ignores (documents, results, pay targets) are never touched.
 */
export function moveFolder(folder: string, from: string, to: string): "moved" | "conflict" | "failed" {
  if (version(folder) !== from) return "conflict";
  const mine = git(folder, "stash", "create").out || from;
  const merged = git(folder, "merge-tree", "--write-tree", "--no-messages", `--merge-base=${from}`, to, mine);
  if (merged.code === 1) return "conflict";
  const tree = merged.out.split("\n")[0] ?? "";
  if (!merged.ok || !tree) return "failed";
  // read-tree checks every file before it writes any, and refuses if one would overwrite a file Git doesn't know.
  const written = git(folder, "add", "--update").ok && git(folder, "read-tree", "-m", "-u", git(folder, "write-tree").out, tree).ok;
  const moved = written && git(folder, "update-ref", "HEAD", to).ok;
  git(folder, "reset", "--quiet");
  return moved ? "moved" : "failed";
}

/** Copies the job-search folder and JobSleuth's data to a new dated folder. */
function backUp(paths: Paths, note: Note, now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const name = `${day} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  let to = join(paths.backups, name);
  for (let n = 2; existsSync(to); n++) to = join(paths.backups, `${name} (${n})`);
  mkdirSync(to, { recursive: true });
  cpSync(paths.folder, join(to, "job-search"), { recursive: true, filter: (path) => basename(path) !== "node_modules" });
  if (existsSync(paths.data)) cpSync(paths.data, join(to, "jobsleuth-data"), { recursive: true });
  writeNote(to, note);
  return to;
}
const writeNote = (backup: string, note: Note) => writeFileSync(join(backup, NOTE), JSON.stringify(note, null, 2));

/**
 * Moves the app to `to` and builds it, or puts `from` back when that fails. The app's files are never the owner's.
 * It builds even when the app is already on `to`, so screens left from before a `git pull` by hand are never served.
 */
function moveApp(app: string, from: string, to: string, steps: Steps): boolean {
  if (from === to) return steps.build(app);
  if (git(app, "reset", "--hard", "--quiet", to).ok && steps.build(app)) return true;
  git(app, "reset", "--hard", "--quiet", from);
  if (!steps.build(app)) steps.say("The earlier version couldn't be built again either. Run bun install, then bun run build.");
  return false;
}

/** Why neither update nor undo can go ahead, or null. Changes nothing but bun.lock, which `bun install` can rewrite. */
function notReady({ app, folder }: Paths): string | null {
  if (!isClone(app)) return `JobSleuth's folder isn't a Git download (${app}).`;
  if (!isClone(folder)) return `Your job-search folder wasn't found, or isn't a Git download (${folder}).`;
  git(app, "checkout", "--quiet", "--", "bun.lock");
  if (git(app, "status", "--porcelain", "--untracked-files=no").out) return "Files in the jobsleuth folder were changed on this computer, and an update would lose them.";
  return null;
}

const TELL = "Please tell the person who shared JobSleuth with you.";
const KEPT = "Your job-search folder wasn't changed, and it works with this version of JobSleuth.";

export function update(paths: Paths, steps: Steps, now = new Date()): Outcome {
  const { say } = steps;
  const problem = notReady(paths);
  if (problem) return say(`${problem} Nothing was changed. ${TELL}`), "stopped";
  say("Looking for a newer version...");
  for (const folder of [paths.app, paths.folder]) {
    if (!git(folder, "fetch", "--quiet", "origin", "main").ok) return say("Couldn't reach GitHub, so nothing was changed. Check your internet connection and try again."), "stopped";
  }
  const before: Versions = { app: version(paths.app), folder: version(paths.folder) };
  const newest: Versions = { app: version(paths.app, "FETCH_HEAD"), folder: version(paths.folder, "FETCH_HEAD") };
  if (before.app === newest.app && before.folder === newest.folder) {
    if (!steps.build(paths.app)) return say(`You already have the newest version, but it couldn't be built. ${TELL}`), "stopped";
    return say("You already have the newest version."), "same";
  }
  // Only ever forwards: a commit made on this computer is the owner's, and stays.
  if (!git(paths.app, "merge-base", "--is-ancestor", before.app, newest.app).ok) return say(`The jobsleuth folder has changes of its own. Nothing was changed. ${TELL}`), "stopped";

  const note: Note = { kind: "update", before, after: null };
  const backup = backUp(paths, note, now);
  say(`Saved a copy of your job-search folder in ${backup}`);

  if (before.app !== newest.app) say("Updating JobSleuth...");
  if (!moveApp(paths.app, before.app, newest.app, steps)) return say(`The new version couldn't be built, so you still have the earlier one. ${TELL}`), "stopped";

  let folder: ReturnType<typeof moveFolder> = "moved";
  if (before.folder !== newest.folder) {
    say("Updating your job-search folder...");
    const forwards = git(paths.folder, "merge-base", "--is-ancestor", before.folder, newest.folder).ok;
    folder = forwards ? moveFolder(paths.folder, before.folder, newest.folder) : "conflict";
  }
  writeNote(backup, { ...note, after: { app: version(paths.app), folder: version(paths.folder) } });
  if (folder === "moved") return say("Updated. Your profile was kept."), "updated";
  say(folder === "conflict" ? `JobSleuth is updated. The job-search update changes something you've personalized, so it was left out. ${KEPT} ${TELL}` : `JobSleuth is updated, but the job-search update couldn't be added. A copy from before is in ${backup}. ${TELL}`);
  return "partly";
}

/** The newest backup an update or undo finished, or null. */
function latest(backups: string): { path: string; note: Note } | null {
  if (!existsSync(backups)) return null;
  const read = (name: string) => {
    try {
      return { path: join(backups, name), note: JSON.parse(readFileSync(join(backups, name, NOTE), "utf8")) as Note };
    } catch {
      return null;
    }
  };
  return readdirSync(backups).sort().reverse().map(read).find((found) => found?.note.after) ?? null;
}

export function undo(paths: Paths, steps: Steps, now = new Date()): Outcome {
  const { say } = steps;
  const problem = notReady(paths);
  if (problem) return say(`${problem} Nothing was changed. ${TELL}`), "stopped";
  const last = latest(paths.backups);
  const current: Versions = { app: version(paths.app), folder: version(paths.folder) };
  const after = last?.note.after;
  if (!last || !after || last.note.kind !== "update" || after.app !== current.app || after.folder !== current.folder) return say("There's no update to undo. Nothing was changed."), "stopped";

  const { before } = last.note;
  const note: Note = { kind: "undo", before: current, after: null };
  const backup = backUp(paths, note, now);
  say(`Saved a copy of your job-search folder in ${backup}`);
  say("Going back to the version before...");
  if (!moveApp(paths.app, current.app, before.app, steps)) return say(`The earlier version couldn't be built, so nothing was undone. ${TELL}`), "stopped";
  const folder = current.folder === before.folder ? "moved" : moveFolder(paths.folder, current.folder, before.folder);
  writeNote(backup, { ...note, after: { app: version(paths.app), folder: version(paths.folder) } });
  if (folder !== "moved") return say(`JobSleuth is back on the earlier version. Your job-search folder couldn't be taken back. ${TELL}`), "partly";
  say("You're back on the version before. Your profile and the jobs you've found were kept. Wait to update again until you hear it's fixed.");
  return "updated";
}

function build(app: string): boolean {
  const run = (...args: string[]) => Bun.spawnSync([process.execPath, ...args], { cwd: app, stdout: "inherit", stderr: "inherit" }).exitCode === 0;
  return run("install", "--frozen-lockfile") && run("run", "build");
}

/** True when JobSleuth answers on its port, so its files are in use and a run may be going. */
async function isOpen(port: number): Promise<boolean> {
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(2000) });
    return (await answer.text()) === "ok";
  } catch {
    return false;
  }
}

async function main(args: string[]): Promise<number> {
  const say = (line: string) => console.log(line);
  const [choice] = args;
  if (args.length > 1 || (choice !== undefined && choice !== "--undo")) return say("Use bun run update, or bun run update --undo."), 1;
  if (!process.env.JOB_SEARCH_DIR) return say("JobSleuth doesn't know where your job-search folder is. Do the last line of install step 5 again, then try in a new window."), 1;
  if (await isOpen(Number(process.env.PORT ?? 3000))) return say("JobSleuth is still open. Press Ctrl+C in its window, then try again. Nothing was changed."), 1;
  const app = resolve(import.meta.dir, "..");
  const paths: Paths = { app, folder: resolve(process.env.JOB_SEARCH_DIR), data: dataDir(), backups: resolve(process.env.BACKUP_DIR ?? join(homedir(), "JobSleuth backups")) };
  if ((choice ? undo : update)(paths, { build, say }) === "stopped") return 1;
  say("Starting JobSleuth. If it's already open in your browser, reload the page.");
  const server = Bun.spawn([process.execPath, "src/server/main.ts"], { cwd: app, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  // Ctrl+C reaches the server too, which closes its run itself; this only waits for it. Elsewhere the signal is passed on.
  for (const signal of CLOSING_SIGNALS) process.on(signal, () => process.platform !== "win32" && server.kill(signal));
  return server.exited;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
