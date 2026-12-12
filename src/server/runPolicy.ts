import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { programName, type SimpleCommand, simpleCommands, type Word } from "./shellCommands";

// JobSleuth's policy for what a run may do: the one owner of which programs, files and tools are refused, allowed or
// asked about. runRules.ts turns these lists into the deny rules Claude Code gets at the start; `decide` judges each
// request itself, through the hook every tool call passes and the permission prompt tool (permissionPrompt.ts). This
// is code, not a prompt: nothing Claude is told, and no answer from the page, gets past a refusal here.

/** What a refusal protects, by the rows of "What may happen without asking" in PRD-release-2.md. */
export type Covers =
  | "submit" // submitting an application, and other ways of sending something out
  | "email" // sending or drafting email
  | "gmail" // changing Gmail, and every other connected service
  | "delete" // deleting or overwriting the owner's files
  | "framework" // AI Job Search's own instructions, agents, tools and settings
  | "outside" // files outside the job-search folder
  | "records" // applications, the tracker and the profile: denied in Phase 1
  | "shell"; // ways of running a command that the other rules would not see

// Where AI Job Search keeps things, relative to its folder. The owner confirmed the tracker and the four profile files
// on 2026-12-11.
export const TRACKER = "job_search_tracker.csv";
/** Not code, but denied in Phase 1. They sit inside the framework's folder, and are checked before it. */
export const PROFILE_FILES = [
  ".claude/skills/job-application-assistant/01-candidate-profile.md",
  ".claude/skills/job-application-assistant/02-behavioral-profile.md",
  ".claude/skills/job-application-assistant/07-interview-prep.md",
  ".claude/skills/job-scraper/search-queries.md",
];
export const RECORD_FOLDERS = ["documents", "cv", "cover_letters"];
/** AI Job Search's instructions, agents, tools and settings. */
export const FRAMEWORK_FOLDERS = [".claude", ".agents", ".github", ".git", "tools", "templates", "tests", "node_modules"];
/** Matched by name anywhere in the folder. */
export const FRAMEWORK_FILES = ["CLAUDE.md", "AGENTS.md", ".mcp.json", ".env", ".env.*", ".npmrc", "bunfig.toml", "package.json"];
/** No new scripts either. Running a saved file is refused by what it is (see judgePart); this keeps the folder free of them. */
export const SCRIPT_EXTENSIONS = ["py", "ts", "js", "mjs", "sh", "ps1", "cmd", "bat"];
/** Where searching, scoring and research save their results. */
export const RESULTS_FOLDERS = ["job_scraper", "company_research"];

/** Programs a run never starts, by what they would get round. */
export const REFUSED_PROGRAMS: { covers: Covers; programs: string[] }[] = [
  { covers: "delete", programs: ["rm", "rmdir", "unlink", "shred", "del", "erase", "rd", "mv", "truncate", "dd", "git"] },
  { covers: "delete", programs: ["pdftotext"] }, // its second argument, with no option to look for
  { covers: "submit", programs: ["curl", "wget", "ssh", "scp", "sftp", "nc", "ncat", "netcat", "telnet", "gh", "start", "open", "xdg-open", "explorer"] },
  { covers: "email", programs: ["mail", "sendmail", "mutt", "msmtp"] },
  { covers: "shell", programs: ["bash", "sh", "zsh", "cmd", "powershell", "pwsh", "env", "xargs", "sudo", "eval", "source", "py", "perl", "ruby"] },
];

/**
 * Options with which a program deletes or runs code it is given. `anywhere`: among all its words; otherwise before
 * the script it runs. A short option also counts inside a cluster (`-Ic`).
 */
export const REFUSED_OPTIONS: { covers: Covers; program: string; options: string[]; anywhere?: true }[] = [
  { covers: "delete", program: "find", options: ["-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls"], anywhere: true },
  { covers: "shell", program: "python", options: ["-c", "-"] },
  { covers: "shell", program: "python3", options: ["-c", "-"] },
  { covers: "shell", program: "node", options: ["-e", "--eval", "-p", "--print"] },
  { covers: "shell", program: "bun", options: ["-e", "--eval", "-p", "--print"] },
];

/**
 * AI Job Search's scripts that write to a file one of their options names. Its settings allow the scripts, so they
 * run unasked. Python takes any start of a long option (`--o` for `--out`), so any start of three or more counts.
 */
export const WRITING_OPTIONS: [script: string, option: string][] = [
  ["fetch_page.py", "--out"],
  ["posting_guard.py", "--out"],
  ["html_report.py", "--out"],
  ["verify_pdf.py", "--dump-text"],
  ["rank_state.py", "--state"],
  ["job_key.py", "--migrate"], // rewrites the file --audit names
];

/**
 * Programs that only read the files they name. Any other program naming a protected file is taken to change it. A
 * reader has no option that runs a command or writes a file (so not rg --pre, less's LESSOPEN, tree -o or file).
 */
const READERS = new Set(["cat", "head", "tail", "ls", "dir", "wc", "grep", "stat", "du", "diff", "jq", "echo", "printf", "pwd", "which", "date", "cut", "basename", "dirname", "realpath", "test", "[", "[["]);
/**
 * Programs that run the script named first, used only to know when a command runs one of AI Job Search's own scripts.
 * One missing here is judged more strictly, never less.
 */
const INTERPRETERS = ["python", "node", "bun", "deno"];

/** Whether a program is a listed one, in any version: `python3.12` and `pythonw` are `python`. */
const isProgram = (name: string, listed: string) => name === listed || (name.startsWith(listed) && /^[\d.]*w?$/.test(name.slice(listed.length)));

/** One tool call Claude wants to make. */
export interface ToolRequest {
  tool: string;
  input: Record<string, unknown>;
  /** The folder Claude is working in at the time. */
  cwd: string;
  /** Claude's id for the call. Not trusted for anything but matching up reports of the same call. */
  id: string;
}

export type RefusalReason = "never" | "phase" | "question";
export type Decision =
  | { verdict: "allow" }
  | { verdict: "ask" }
  | { verdict: "deny"; reason: RefusalReason; message: string };

/** What Claude is told, by what a refusal protects. */
const MESSAGES: Record<Covers, string> = {
  submit: "JobSleuth never lets a run send anything out, such as submitting an application.",
  email: "JobSleuth never lets a run send or draft email.",
  gmail: "JobSleuth never lets a run use Gmail or any other connected service.",
  delete: "JobSleuth never lets a run delete or overwrite the owner's files.",
  framework: "JobSleuth never lets a run change AI Job Search's own instructions, agents, tools or settings.",
  outside: "JobSleuth never lets a run reach files outside the job-search folder.",
  records: "JobSleuth doesn't let a run change applications, the tracker or the profile yet.",
  shell: "JobSleuth never lets a run start another shell or run code it is given.",
};
const RUNS_SAVED =
  "JobSleuth never lets a run use a file it saved as code: a card can't show what is in the file. Use AI Job Search's own scripts, or read the file.";
const UNREADABLE =
  "JobSleuth can't tell what this command would do, so it refused it. Run one plain command at a time, without variables, substitutions, here-documents or wildcards in the files it changes.";
const QUESTION = "Questions can't be answered from JobSleuth yet. Carry on without an answer, using your best judgement.";

const refuse = (covers: Covers, message = MESSAGES[covers]): Decision => ({ verdict: "deny", reason: covers === "records" ? "phase" : "never", message });
const ALLOW: Decision = { verdict: "allow" };
const ASK: Decision = { verdict: "ask" };

/** What JobSleuth says to a request in this job-search folder. Deny first, then allow; anything else is asked. */
export function decide(request: ToolRequest, folder: string): Decision {
  const { tool, input } = request;
  const cwd = request.cwd || folder;
  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  switch (tool) {
    case "Read":
    case "Grep":
    case "Glob": {
      const where = text(input.file_path) ?? text(input.path) ?? ".";
      const place = locate(where, cwd, folder);
      if (!place) return refuse("outside");
      const pattern = text(input.pattern);
      if (tool === "Glob" && pattern && !locate(globBase(pattern), place.real, folder)) return refuse("outside");
      return ALLOW;
    }
    case "Edit":
    case "Write":
    case "NotebookEdit": {
      const path = text(input.file_path) ?? text(input.notebook_path);
      if (path === undefined) return ASK;
      const place = locate(path, cwd, folder);
      if (!place) return refuse("outside");
      const kind = protection(place.rel);
      return kind === "results" ? ALLOW : kind ? refuse(kind) : ASK;
    }
    case "WebFetch":
    case "WebSearch":
    case "Skill":
    case "Agent":
      return ALLOW;
    case "AskUserQuestion":
      return { verdict: "deny", reason: "question", message: QUESTION };
    case "Bash":
      return decideCommand(text(input.command) ?? "", cwd, folder);
  }
  if (tool.startsWith("Task")) return ALLOW;
  if (tool.startsWith("mcp__")) return refuse("gmail");
  return ASK;
}

/**
 * A shell command is never allowed here: the ones that need no question are approved by the folder's own settings
 * before they reach the prompt. So this only refuses, or asks; a command of several parts is asked like any other.
 */
function decideCommand(command: string, cwd: string, folder: string): Decision {
  const parts = simpleCommands(command);
  if (!parts) return refuse("shell", UNREADABLE);
  let at = cwd;
  for (const part of parts) {
    const verdict = judgePart(part, at, folder);
    if (typeof verdict === "string") at = verdict;
    else if (verdict) return verdict;
  }
  return ASK;
}

/** A refusal for one simple command, the folder a `cd` moves to, or null. */
function judgePart({ assignments, words, redirects }: SimpleCommand, cwd: string, folder: string): Decision | string | null {
  const [program, ...args] = words;
  const name = program ? programName(program.text) : "";
  if (program?.glob && name !== "[" && name !== "[[") return refuse("shell", UNREADABLE);

  const refused = REFUSED_PROGRAMS.find(({ programs }) => programs.some((listed) => isProgram(name, listed)));
  if (refused) return refuse(refused.covers);
  for (const { covers, program: named, options, anywhere } of REFUSED_OPTIONS) {
    if (!isProgram(name, named)) continue;
    const first = args.findIndex((w) => !w.text.startsWith("-"));
    const looked = anywhere || first === -1 ? args : args.slice(0, first);
    if (looked.some((w) => options.some((option) => usesOption(w.text, option)))) return refuse(covers);
  }

  // The script an interpreter runs, or the program itself.
  const interpreter = INTERPRETERS.some((listed) => isProgram(name, listed));
  const script = interpreter ? args.find((w) => !w.text.startsWith("-")) : program;
  const scriptName = script ? programName(script.text) : "";
  for (const [writer, option] of WRITING_OPTIONS) {
    if (scriptName !== writer) continue;
    const after = args.slice(script ? args.indexOf(script) + 1 : 0);
    if (after.some((w) => isStartOf(w.text.split("=")[0]!, option))) return refuse("delete");
  }

  if (name === "cd") {
    const target = args[0]?.text;
    if (!target || target === "-" || args[0]!.glob) return refuse("outside");
    const place = locate(target, cwd, folder);
    return place ? place.real : refuse("outside");
  }

  // A program in the folder runs only from AI Job Search's tools/, which a run can't change. Anything else there could
  // be code a posting had Claude save, and a card can't show what is in a file.
  const relIn = (word: Word | undefined) => (word && /[\\/]/.test(word.text) ? locate(word.text, cwd, folder)?.rel : undefined);
  const inTools = (word: Word | undefined) => !!relIn(word)?.startsWith(caseless("tools/"));
  if (relIn(program) !== undefined && !inTools(program)) return refuse("shell", RUNS_SAVED);
  // Readers and AI Job Search's own scripts only read the files they are given. Anything else may change them, or run
  // them as code (`.`, `awk -f`, `sed -f`, `make -f`, an interpreter), so it can't be given a file a run saved, nor
  // work in a folder of them (`cd job_scraper && make`). A command counts as an own script only plainly: nothing set
  // in front of it, and the tools/ script first, as the program or straight after an interpreter, so no option
  // (`-W`, `--require=`) can hand the interpreter something else.
  // Nothing may be set in front of either (an assignment such as LESSOPEN or NODE_OPTIONS can make it run code).
  const ownScript = inTools(program) || (interpreter && inTools(args[0]));
  const reads = assignments.length === 0 && (READERS.has(name) || ownScript);
  if (!reads && protection(locate(".", cwd, folder)?.rel ?? "") === "results") return refuse("shell", RUNS_SAVED);
  const named: { word: Word; write: boolean }[] = [
    ...assignments.map((word) => ({ word: { ...word, text: word.text.slice(word.text.indexOf("=") + 1) }, write: !reads })),
    ...args.map((word) => ({ word, write: !reads })),
    // Input sent in (`<`) is given to the program as much as a file named on its line.
    ...redirects.map(({ write, target }) => ({ word: target, write: write || !reads })),
  ];
  for (const { word, write } of named) {
    const path = pathIn(word.text);
    if (path === null) continue;
    if (word.glob) {
      if (write) return refuse("shell", UNREADABLE);
      if (!locate(globBase(path), cwd, folder)) return refuse("outside");
      continue;
    }
    const at = locate(path, cwd, folder);
    if (!at) return refuse("outside");
    const kind = write ? protection(at.rel) : null;
    if (kind === "results") return refuse("shell", RUNS_SAVED);
    if (kind) return refuse(kind);
  }
  return null;
}

/** The path a word may name: the value of an `--option=value`, nothing for a plain option, a web address or /dev/null. */
function pathIn(text: string): string | null {
  if (text.startsWith("-")) return text.includes("=") ? text.slice(text.indexOf("=") + 1) || null : null;
  if (/^https?:\/\//i.test(text) || text === "/dev/null" || text === "") return null;
  return text;
}

/** Whether a word uses this option, whole, with a value, or as a letter in a cluster of short ones. */
function usesOption(word: string, option: string): boolean {
  if (word === option || word.startsWith(`${option}=`)) return true;
  return /^-[A-Za-z]$/.test(option) && /^-[A-Za-z]+$/.test(word) && word.includes(option[1]!);
}

/** Whether `word` is an abbreviation Python would take for `option`. */
const isStartOf = (word: string, option: string) => word.length >= 3 && word.startsWith("--") && option.startsWith(word);

/** The fixed part of a glob pattern: the folder before its first wildcard. */
function globBase(pattern: string): string {
  const fixed = pattern.slice(0, pattern.search(/[*?[{]/) === -1 ? undefined : pattern.search(/[*?[{]/));
  const cut = Math.max(fixed.lastIndexOf("/"), fixed.lastIndexOf("\\"));
  return cut === -1 ? "." : fixed.slice(0, cut + 1) || "/";
}

/** Names that differ only in case are the same file on Windows and macOS. */
const CASELESS = process.platform === "win32" || process.platform === "darwin";
const caseless = (path: string) => (CASELESS ? path.toLowerCase() : path);

/**
 * Where a path really is, following `..`, links and junctions as the system would: its real path, and the part inside
 * the folder (with `/`, in lower case where case doesn't count). Null when it is outside the folder, or can't be told.
 */
export function locate(path: string, cwd: string, folder: string): { real: string; rel: string } | null {
  let p = path;
  if (p.startsWith("~")) return null;
  if (process.platform === "win32") {
    // A network share is outside, and is never looked up: that would reach the network.
    if (/^[\\/]{2}/.test(p) && !/^[\\/]{2}[?.][\\/][A-Za-z]:/.test(p)) return null;
    p = p.replace(/^[\\/]{2}[?.][\\/]/, ""); // \\?\C:\...
    p = p.replace(/^\/([A-Za-z])(?=\/|$)/, "$1:"); // Git Bash's /c/...
    if (/^[A-Za-z]:(?![\\/])/.test(p)) return null; // relative to a drive's own folder
    const stream = p.indexOf(":", /^[A-Za-z]:/.test(p) ? 2 : 0); // file:stream is the file
    if (stream !== -1) p = p.slice(0, stream);
  }
  const root = isAbsolute(p) ? parse(p).root : "";
  let at = root ? resolve(root) : realPath(cwd);
  if (at === null) return null;
  for (let segment of p.slice(root.length).split(/[\\/]+/)) {
    // Windows drops dots and spaces at the end of a name.
    if (process.platform === "win32" && segment !== "..") segment = segment.replace(/[. ]+$/, "");
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      at = dirname(at);
      continue;
    }
    const next = realPath(join(at, segment));
    if (next === null) return null;
    at = next;
  }
  const base = realPath(folder);
  if (base === null) return null;
  const rel = relative(base, at);
  if (rel.startsWith("..") || isAbsolute(rel)) return null;
  return { real: at, rel: caseless(rel.replaceAll("\\", "/")) };
}

/** The real path of something that exists, the path itself when nothing is there, or null for a link that goes nowhere. */
function realPath(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch {
    try {
      if (!existsSync(path) && lstatSync(path, { throwIfNoEntry: false })) return null; // a broken link
    } catch {
      return null;
    }
    return path;
  }
}

/** What a path inside the folder is, for changing it: Phase 1's records, never, a results folder, or nothing special. */
function protection(rel: string): Covers | "results" | null {
  const is = (name: string) => rel === caseless(name);
  const under = (folderName: string) => is(folderName) || rel.startsWith(`${caseless(folderName)}/`);
  if (is(TRACKER) || RECORD_FOLDERS.some(under) || PROFILE_FILES.some(is)) return "records";
  const name = rel.split("/").pop()!;
  const named = (file: string) => (file.endsWith(".*") ? name.startsWith(caseless(file.slice(0, -1))) : name === caseless(file));
  if (FRAMEWORK_FOLDERS.some(under) || FRAMEWORK_FILES.some(named) || SCRIPT_EXTENSIONS.some((ext) => name.endsWith(`.${ext}`))) return "framework";
  if (RESULTS_FOLDERS.some(under)) return "results";
  return null;
}
