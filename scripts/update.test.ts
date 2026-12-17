import { afterEach, beforeEach, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Paths, undo, update } from "./update";

// Each test starts Git many times, which is slow on Windows.
setDefaultTimeout(60_000);

// Real Git on temporary folders: two "GitHub" folders, and the owner's two clones of them. No network.
let root: string;
let paths: Paths;
let said: string[];
let builds: string[];
const RULES = ".claude/rules.md";
const START = ["# Rules", "", "- Commute: [YOUR_CITY]", "", "Text.", "", "## Skip", "", "One per line.", "", "## End", ""].join("\n");

const git = (folder: string, ...args: string[]) => {
  const done = Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: folder, stdout: "pipe", stderr: "pipe" });
  if (done.exitCode !== 0) throw new Error(done.stderr.toString());
  return done.stdout.toString().trim();
};
const read = (folder: string, name: string) => readFileSync(join(folder, name), "utf8").replaceAll("\r\n", "\n");
/** Saves a file in one of the "GitHub" folders as its next version. */
const release = (which: "app" | "kit", name: string, text: string) => {
  const folder = join(root, `${which}-origin`);
  mkdirSync(join(folder, name, ".."), { recursive: true });
  writeFileSync(join(folder, name), text);
  git(folder, "add", "-A");
  git(folder, "commit", "-qm", name);
};
const personalize = () => writeFileSync(join(paths.folder, RULES), read(paths.folder, RULES).replace("[YOUR_CITY]", "Springfield").replace("One per line.\n", "One per line.\n\n- Example Corp\n"));
const steps = (ok: (app: string) => boolean = () => true) => ({
  say: (line: string) => void said.push(line),
  build: (app: string) => (builds.push(read(app, "app.txt")), ok(app)),
});
/** Every file but Git's own, with its exact bytes. */
const everything = (folder: string) =>
  Object.fromEntries((readdirSync(folder, { recursive: true, withFileTypes: true })).filter((f) => f.isFile() && !join(f.parentPath, f.name).includes(`${join(folder, ".git")}`)).map((f) => [join(f.parentPath, f.name), readFileSync(join(f.parentPath, f.name)).toString("base64")]));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "jobsleuth-update-"));
  [said, builds] = [[], []];
  for (const name of ["app-origin", "kit-origin"]) git(root, "init", "-q", "-b", "main", name);
  release("app", "app.txt", "one");
  release("kit", RULES, START);
  release("kit", ".gitignore", "pay.json\n");
  git(root, "clone", "-q", "app-origin", "app");
  git(root, "clone", "-q", "kit-origin", "job-search");
  paths = { app: join(root, "app"), folder: join(root, "job-search"), data: join(root, "data"), backups: join(root, "backups") };
  mkdirSync(paths.data);
  writeFileSync(join(paths.data, "app.db"), "runs");
  personalize();
  writeFileSync(join(paths.folder, "pay.json"), "{}");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test("an update brings both folders up to date and keeps the profile", () => {
  release("app", "app.txt", "two");
  release("kit", RULES, `${START}\n## New rules\n`);
  release("kit", "tool.txt", "new tool");
  expect(update(paths, steps())).toBe("updated");
  expect(read(paths.app, "app.txt")).toBe("two");
  const rules = read(paths.folder, RULES);
  for (const line of ["Springfield", "- Example Corp", "## New rules"]) expect(rules).toContain(line);
  expect(read(paths.folder, "tool.txt")).toBe("new tool");
  expect(read(paths.folder, "pay.json")).toBe("{}");
  // The profile stays a change of the owner's, so the next update carries it over too.
  expect(git(paths.folder, "status", "--porcelain")).toBe(`M ${RULES}`);
  release("kit", "tool.txt", "newer tool");
  expect(update(paths, steps())).toBe("updated");
  expect(read(paths.folder, RULES)).toBe(rules);
});

test("the copy made first holds the profile, ignored files and JobSleuth's data", () => {
  const profile = read(paths.folder, RULES);
  release("kit", RULES, `${START}\n## New rules\n`);
  update(paths, steps(), new Date(2030, 0, 2, 3, 4, 5));
  const backup = join(paths.backups, "2030-01-02 03.04.05");
  expect(read(join(backup, "job-search"), RULES)).toBe(profile);
  expect(existsSync(join(backup, "job-search", "pay.json"))).toBe(true);
  expect(read(join(backup, "jobsleuth-data"), "app.db")).toBe("runs");
});

test("a kit change that conflicts with the profile leaves the folder exactly as it was, with the app updated", () => {
  release("app", "app.txt", "two");
  release("kit", "tool.txt", "new tool");
  release("kit", RULES, START.replace("[YOUR_CITY]", "[YOUR_TOWN]"));
  const [files, head] = [everything(paths.folder), git(paths.folder, "rev-parse", "HEAD")];
  expect(update(paths, steps())).toBe("partly");
  expect(everything(paths.folder)).toEqual(files);
  expect(git(paths.folder, "rev-parse", "HEAD")).toBe(head);
  expect(git(paths.folder, "status", "--porcelain")).toBe(`M ${RULES}`);
  expect(read(paths.app, "app.txt")).toBe("two");
  expect(said.at(-1)).toContain("wasn't changed");
});

test("a new kit file never overwrites one of the owner's with the same name", () => {
  writeFileSync(join(paths.folder, "notes.txt"), "mine");
  release("kit", "notes.txt", "theirs");
  const files = everything(paths.folder);
  expect(update(paths, steps())).toBe("partly");
  expect(everything(paths.folder)).toEqual(files);
  expect(git(paths.folder, "status", "--porcelain").split("\n")).toEqual([`M ${RULES}`, "?? notes.txt"]);
});

test("a build that fails puts the app back and leaves the job-search folder alone", () => {
  release("app", "app.txt", "broken");
  release("kit", "tool.txt", "new tool");
  expect(update(paths, steps((app) => read(app, "app.txt") !== "broken"))).toBe("stopped");
  expect(builds).toEqual(["broken", "one"]);
  expect(read(paths.app, "app.txt")).toBe("one");
  expect(existsSync(join(paths.folder, "tool.txt"))).toBe(false);
});

test("nothing new: nothing is copied, and the app is built in case it was pulled by hand", () => {
  expect(update(paths, steps())).toBe("same");
  expect(builds).toEqual(["one"]);
  expect(existsSync(paths.backups)).toBe(false);
});

test("GitHub out of reach, or changed app files: stops before changing anything", () => {
  release("app", "app.txt", "two");
  writeFileSync(join(paths.app, "app.txt"), "edited here");
  expect(update(paths, steps())).toBe("stopped");
  expect(read(paths.app, "app.txt")).toBe("edited here");
  git(paths.app, "checkout", "-q", "--", "app.txt");
  rmSync(join(root, "app-origin"), { recursive: true, force: true });
  expect(update(paths, steps())).toBe("stopped");
  expect(said.at(-1)).toContain("internet");
  expect(existsSync(paths.backups)).toBe(false);
});

test("undo goes back to both earlier versions and keeps what changed since", () => {
  release("app", "app.txt", "two");
  release("kit", RULES, `${START}\n## New rules\n`);
  release("kit", "tool.txt", "new tool");
  expect(update(paths, steps())).toBe("updated");
  writeFileSync(join(paths.folder, RULES), read(paths.folder, RULES).replace("- Example Corp", "- Example Corp\n- Sample Inc"));
  writeFileSync(join(paths.folder, "found.json"), "jobs found since");
  expect(undo(paths, steps())).toBe("updated");
  expect(read(paths.app, "app.txt")).toBe("one");
  const rules = read(paths.folder, RULES);
  for (const line of ["Springfield", "- Example Corp\n- Sample Inc"]) expect(rules).toContain(line);
  expect(rules).not.toContain("## New rules");
  expect(existsSync(join(paths.folder, "tool.txt"))).toBe(false);
  expect(read(paths.folder, "found.json")).toBe("jobs found since");
  // Once undone there is nothing left to undo, and the next update goes forward again.
  expect(undo(paths, steps())).toBe("stopped");
  expect(update(paths, steps())).toBe("updated");
  expect(read(paths.app, "app.txt")).toBe("two");
});

test("undo with no update does nothing", () => {
  expect(undo(paths, steps())).toBe("stopped");
  expect(builds).toEqual([]);
});
