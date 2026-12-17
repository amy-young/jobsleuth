import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { DOCUMENT_KINDS } from "../shared/documents";
import { OFFERED_WHYS } from "../shared/hidden";
import { DOCUMENTS, type FileProblem, MAX_FILE_BYTES } from "../shared/profile";
import {
  DECISIONS,
  isProfileSection,
  type ProfileChange,
  type ProfileSection,
  RULE_PLACE_KEYS,
  type RulePlace,
  type RefusalReason as SharedRefusalReason,
  type Run,
  type RunType,
} from "../shared/run";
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
  | "records" // applications, the tracker and the profile: not allowed yet, but as the drafting and profile approvals let
  | "shell"; // ways of running a command that the other rules would not see

// Where AI Job Search keeps things, relative to its folder. The owner confirmed the tracker and the four profile files
// on 2026-12-11.
export const TRACKER = "job_search_tracker.csv";
/** The owner's job types, in order of priority, which /job-scraper searches (jobTypes.ts reads them). */
export const SEARCH_QUERIES = ".claude/skills/job-scraper/search-queries.md";
export const CANDIDATE_PROFILE = ".claude/skills/job-application-assistant/01-candidate-profile.md";
export const BEHAVIORAL_PROFILE = ".claude/skills/job-application-assistant/02-behavioral-profile.md";
/**
 * Not code, so not never: changed only by an Edit the owner approved, in an Apply run (`profileChange`). They sit
 * inside the framework's folder, and are checked before it.
 */
export const PROFILE_FILES = [
  CANDIDATE_PROFILE,
  BEHAVIORAL_PROFILE,
  ".claude/skills/job-application-assistant/07-interview-prep.md",
  SEARCH_QUERIES,
];
export const RECORD_FOLDERS = [DOCUMENTS, "cv", "cover_letters"];
/**
 * How jobs are judged, which Score jobs follows: its location rules and deal-breakers are two of the RULE_PLACES. Not a profile
 * file: outside a Remember run it is AI Job Search's own, never changed.
 */
export const JOB_EVALUATION = ".claude/skills/job-application-assistant/04-job-evaluation.md";
/** How the owner writes, which drafting follows; My profile shows it. Not one of PROFILE_FILES: no run changes it. */
export const WRITING_STYLE = ".claude/skills/job-application-assistant/03-writing-style.md";
/**
 * AI Job Search's own instructions, at the top of its folder: never changed, but for the location lines of its Candidate
 * Profile section (`candidateLocation`), and those only by a My profile change for Location and work style.
 */
export const CLAUDE_MD = "CLAUDE.md";

/**
 * A location line of CLAUDE.md's Candidate Profile section, as `- **Location:** Denver` or `Work arrangement: hybrid`:
 * an optional list marker and `**`, then a label before `:` that starts with location, work arrangement or style,
 * remote, hybrid, on-site or in office, office days, relocation, commute or time zone, in any case. Untried against a
 * real CLAUDE.md: the format is assumed.
 */
export const LOCATION_LINE =
  /^ {0,3}(?:[-*+][ \t]+)?(?:\*\*)?(?:locations?|work[ -]?(?:arrangement|style)|remote|hybrid|on[- ]?site|in[- ]office|office days|relocat\w*|commut\w*|time[ -]?zones?)\b[^:\n]*:/i;

/**
 * The places a run may read, and change by Edits the owner approves (`decidePlaces`): each a section of one file, found
 * by its heading (after `##` to `####`, trimmed, any case), or, with `line`, the one unbroken run of lines matching it
 * inside that section. The one list of which files, headings and lines these are. A heading that isn't there, or is
 * there twice, is no place, and so is a section with no such run of lines, or two: nothing is read or changed there.
 */
export const RULE_PLACES: Record<RulePlace, { file: string; heading: RegExp; line?: RegExp }> = {
  skip: { file: SEARCH_QUERIES, heading: /^companies to skip$/i },
  // Pay, the kind of role and seniority, which Find jobs and Score jobs leave out. JobSleuth never adds the heading.
  rolesAndPay: { file: SEARCH_QUERIES, heading: /^roles and pay to avoid$/i },
  locationFilter: { file: SEARCH_QUERIES, heading: /^location filter$/i },
  // AI Job Search's own file keeps them, location deal-breakers included, under "### 4. Location & Logistics (Pass/Fail + Notes)".
  locationRules: { file: JOB_EVALUATION, heading: /^(?:location rules?|(?:\d+\.\s*)?location\s*(?:&|and)\s*logistics(?:\s*\(.*\))?)$/i },
  dealBreakers: { file: JOB_EVALUATION, heading: /^deal[- ]?breakers?$/i },
  candidateLocation: { file: CLAUDE_MD, heading: /^candidate profile$/i, line: LOCATION_LINE },
};

/** The places a Remember run may read and change. Never CLAUDE.md's. */
export const REMEMBER_PLACES: readonly RulePlace[] = ["skip", "rolesAndPay", "locationFilter", "locationRules", "dealBreakers"];

/**
 * The places a My profile change run for each section may read and change: every copy of that section's rules, so one
 * approval changes them all. A section adds its own here; the rules a change run is held to don't change.
 */
export const PROFILE_SECTION_PLACES: Record<ProfileSection, readonly RulePlace[]> = {
  location: ["locationFilter", "locationRules", "candidateLocation"],
};

/** The places this run may read and change: none, but for a Remember run and a My profile change run (by its section). */
export function placesFor(run: Pick<Run, "type"> & Partial<Pick<Run, "focus">>): readonly RulePlace[] {
  if (run.type === "remember") return REMEMBER_PLACES;
  return run.type === "change" && isProfileSection(run.focus) ? PROFILE_SECTION_PLACES[run.focus] : [];
}

const filesOf = (places: readonly RulePlace[]) => [...new Set(places.map((place) => RULE_PLACES[place].file))];

/**
 * The files in AI Job Search's own folders that a run of each type may change, each change only once the owner has
 * approved it: Apply's profile additions (profileChange), Remember's rule changes and a My profile change run's
 * (ruleChange). Claude Code applies its deny rules before the hook that proposes these changes, so runRules.ts keeps
 * its rules off them and off every folder that holds them.
 */
export const APPROVED_CHANGES: Record<RunType, string[]> = {
  rank: [],
  scrape: [],
  apply: PROFILE_FILES,
  remember: filesOf(REMEMBER_PLACES),
  change: filesOf(Object.values(PROFILE_SECTION_PLACES).flat()),
};
/** AI Job Search's instructions, agents, tools and settings. */
export const FRAMEWORK_FOLDERS = [".claude", ".agents", ".github", ".git", "tools", "templates", "tests", "node_modules"];
/** Matched by name anywhere in the folder. */
export const FRAMEWORK_FILES = [CLAUDE_MD, "AGENTS.md", ".mcp.json", ".env", ".env.*", ".npmrc", "bunfig.toml", "package.json"];
/** No new scripts either. Running a saved file is refused by what it is (see judgePart); this keeps the folder free of them. */
export const SCRIPT_EXTENSIONS = ["py", "ts", "js", "mjs", "sh", "ps1", "cmd", "bat"];
/** Where searching, scoring and research save their results. */
export const RESULTS_FOLDERS = ["job_scraper", "company_research"];

// What an Apply run may write once the owner chooses Draft it (`drafting`), and only then: that draft's CV and cover
// letter, its saved posting and its row in the tracker. Nothing else among the records, and none of these that were
// there before Draft it (draftFilesIn), but for the tracker gaining lines. The profile files change only by the
// owner's approval of each change (`profileChange`), whether or not the run is drafting.
/** Where the CV and cover letter go: straight inside these folders, nowhere below them. The CV's comes first. */
export const DRAFT_FOLDERS: string[] = Object.values(DOCUMENT_KINDS).map(({ folder }) => folder);
export const DRAFT_EXTENSIONS = ["tex", "pdf"];
/** What building a PDF leaves beside it, which the draft may remove (the one `rm` a run is let start). */
export const BUILD_EXTENSIONS = ["aux", "log", "out", "fls", "fdb_latexmk", "synctex.gz", "xdv", "toc"];
/** The program that removes them. */
export const CLEANUP_PROGRAM = "rm";
/** The posting, saved beside the application. Written once: never over one already there. */
const POSTING_FILE = /^documents\/applications\/[^/]+\/job_posting\.md$/;
/** AI Job Search's script that builds a draft's PDFs from its .tex files. */
export const BUILD_SCRIPT = "build_pdf.py";
/**
 * AI Job Search's script that makes a cover letter's Word copy, `cover_letters/<name>.docx`, beside its PDF, and checks
 * that its words match the PDF. It writes the file itself, so no Edit or Write of a .docx is ever allowed.
 */
export const WORD_SCRIPT = "cover_to_docx.py";
/** AI Job Search's scripts that write the draft's files, which run only after Draft it. */
export const DRAFT_SCRIPTS = [BUILD_SCRIPT, WORD_SCRIPT];

/**
 * Programs named in the start-up deny rules (runRules.ts), by what they would get round. `decide` refuses everything off
 * READERS anyway; here they choose the message Claude is given, and that the panel shows the refusal as never allowed
 * rather than as a program not on JobSleuth's list.
 */
export const REFUSED_PROGRAMS: { covers: Covers; programs: string[] }[] = [
  { covers: "delete", programs: ["rm", "rmdir", "unlink", "shred", "del", "erase", "rd", "mv", "truncate", "dd", "git"] },
  { covers: "delete", programs: ["pdftotext"] }, // its second argument, with no option to look for
  { covers: "submit", programs: ["curl", "wget", "ssh", "scp", "sftp", "nc", "ncat", "netcat", "telnet", "gh", "start", "open", "xdg-open", "explorer"] },
  { covers: "email", programs: ["mail", "sendmail", "mutt", "msmtp"] },
  { covers: "shell", programs: ["bash", "sh", "zsh", "cmd", "powershell", "pwsh", "env", "xargs", "sudo", "eval", "source", "py", "perl", "ruby"] },
];

/**
 * Options with which a program deletes or runs code it is given, for the start-up deny rules (runRules.ts). `decide`
 * refuses these programs anyway; with one of these options it says why as REFUSED_PROGRAMS does. `anywhere`: among all
 * its words; otherwise right after the program.
 */
export const REFUSED_OPTIONS: { covers: Covers; program: string; options: string[]; anywhere?: true }[] = [
  { covers: "delete", program: "find", options: ["-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls"], anywhere: true },
  { covers: "shell", program: "python", options: ["-c", "-"] },
  { covers: "shell", program: "python3", options: ["-c", "-"] },
  { covers: "shell", program: "node", options: ["-e", "--eval", "-p", "--print"] },
  { covers: "shell", program: "bun", options: ["-e", "--eval", "-p", "--print"] },
];

/**
 * Programs off READERS that change the files they name: always, or with one of these options (also glued to its value,
 * `-i.bak`, `--output=x`). `decide` refuses them anyway; named with one of AI Job Search's files or a Phase 1 record,
 * the refusal is that row's, as it is for Edit. Any other program off the list only reads, as far as the reason goes.
 */
const WRITES_NAMED: { program: string; options?: string[] }[] = [
  { program: "cp" },
  { program: "tee" },
  { program: "touch" },
  { program: "install" },
  { program: "ln" },
  { program: "sed", options: ["-i", "--in-place"] },
  { program: "sort", options: ["-o", "--output"] },
  { program: "tree", options: ["-o"] },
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
 * The programs a shell command in a run may start, besides `cd` and AI Job Search's own scripts (see ownScript).
 * Each only reads the files it names, and has no option that runs a command or writes a file (so not rg --pre,
 * less's LESSOPEN, tree -o, printf -v or test -v). Anything else is refused, never asked; the list grows only by a
 * deliberate change here.
 */
export const READERS = new Set(["cat", "head", "tail", "ls", "dir", "wc", "grep", "stat", "du", "diff", "jq", "echo", "pwd", "which", "date", "cut", "basename", "dirname", "realpath", "true", "false"]);
/** A portal's CLI, by its place in the folder: `bun run` runs it as one of AI Job Search's own scripts. */
const PORTAL_CLI = /^\.agents\/skills\/[^/]+\/cli\/src\/cli\.ts$/;
/** AI Job Search's check of a posting's text, which reads it from its input with `--text`. */
const POSTING_GUARD = "tools/posting_guard.py";
/** How a run reads a posting without a question (readsPosting): its portal CLI's detail, piped straight into the posting guard. */
export const READ_POSTING = `bun run .agents/skills/<portal>/cli/src/cli.ts detail <url> --format plain | python ${POSTING_GUARD} --text --json`;
/** Programs that run the script named first, so that `python tools/x.py` is known as one of AI Job Search's own. */
const INTERPRETERS = ["python", "node", "bun"];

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
  /** Claude's conversation, as the hook is told it; the prompt tool isn't. */
  session?: string;
}

/** The reasons a policy refusal can have; the panel names each (src/web/runText.ts). */
export type RefusalReason = Extract<SharedRefusalReason, "never" | "unlisted" | "phase">;
export type Decision =
  /** `spends`: the call is the owner's approved change, which runs.ts marks as spent on this call. */
  | { verdict: "allow"; spends?: true }
  | { verdict: "ask" }
  | { verdict: "deny"; reason: RefusalReason; message: string }
  /** A change to the profile, or a Remember run's to a rule place, which the run holds for the owner to approve or decline. */
  | { verdict: "propose"; change: ProfileChange };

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
const UNKNOWN_PROGRAM = `JobSleuth lets a run start only programs that can't run code they are given: ${[...READERS].join(", ")}, and AI Job Search's own scripts. Use Read, Grep or Glob, or those scripts.`;
/** What an Apply run is told when it tries to write the draft before the owner chose to. */
const DRAFT_FIRST =
  `JobSleuth doesn't let this run write anything until the owner chooses ${DECISIONS.draft.go}. Ask with AskUserQuestion, header ` +
  `"${DECISIONS.draft.header}", with the fit check in full as the question and the choices "${DECISIONS.draft.go}" and "${DECISIONS.draft.decline}".`;
const PROFILE_ADD_ONLY =
  "JobSleuth lets a run only add to the profile: Edit the file, with old_string text already there and new_string keeping it with the addition. " +
  "The owner approves each change. Otherwise leave the profile as it is and carry on with the application.";
const ONLY_APPROVED =
  "JobSleuth lets this run make only the change the owner approved, exactly as shown: Edit the same file with the same old_string and new_string.";
const REMEMBER_ONLY = "This run may only read the sections JobSleuth named and propose one Edit at a time inside one of them.";
const REMEMBER_READS =
  "JobSleuth lets this run read only the sections it named, with Read, the file_path as given and the offset and limit of the section's lines.";
const RULE_INSIDE =
  "JobSleuth lets this run change only the inside of one named section: one Edit with old_string found once there, keeping the section's heading as it is and adding no heading. " +
  "old_string may start with the heading line itself (as for an empty section), when new_string starts with the same heading line.";
const LINES_INSIDE =
  "JobSleuth lets this run change only the named lines: one Edit with old_string found once inside them, after which every line it touches is still one of those lines, none empty and none a heading.";
const ONE_PER_PLACE = "This run already holds a change for this place; finish now or change another place.";
const SUGGESTED_BEFORE = "This change was already suggested in this run; don't suggest it again.";
const NO_MORE = "This run has made as many suggestions as it may. Finish now.";
const UNREADABLE =
  "JobSleuth can't tell what this command would do, so it refused it. Run one plain command at a time, without variables, substitutions, here-documents or wildcards in the files it changes.";

const refuse = (covers: Covers, message = MESSAGES[covers]): Decision => ({ verdict: "deny", reason: covers === "records" ? "phase" : "never", message });
/**
 * A program off READERS that does nothing the never or Phase 1 rows cover, as far as JobSleuth can tell: refused all the
 * same, as a gap in JobSleuth's list.
 */
const UNLISTED: Decision = { verdict: "deny", reason: "unlisted", message: UNKNOWN_PROGRAM };
const ALLOW: Decision = { verdict: "allow" };
const ASK: Decision = { verdict: "ask" };

/**
 * The owner's approval of one proposed change, which allows that exact Edit once. `use` is the tool call it was
 * first allowed for, since the hook and then the permission prompt tool judge the same call; null until then.
 */
export interface Approval {
  change: ProfileChange;
  use: string | null;
}

/** The most changes one Remember run may suggest: no more than the choices in "What didn't work?". */
export const MAX_SUGGESTIONS = OFFERED_WHYS.length;

/**
 * What a decision depends on about the run: its type; once the owner has chosen Draft it, the draft's files that were
 * there then; a Remember run's suggestions so far; a change run's section (`focus`) and the edits it holds; and the
 * change the owner approved, if any.
 */
export type PolicyRun = Pick<Run, "type" | "drafting" | "suggestions"> & Partial<Pick<Run, "focus" | "change">> & { approved?: Approval | null };

/**
 * What JobSleuth says to a request in this job-search folder, during this run. Deny first, then allow; anything else
 * is asked.
 */
export function decide(request: ToolRequest, folder: string, run: PolicyRun): Decision {
  // An allowlist: nothing from the general rules below applies.
  if (run.type === "remember" || run.type === "change") return decidePlaces(request, folder, run, placesFor(run));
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
      if (kind === "draft") {
        if (!run.drafting) return draftFirst(run);
        // What this run made is its own. What was there before stays as it was, but the tracker, which may gain lines.
        if (!run.drafting.includes(place.rel)) return ALLOW;
        return place.rel === caseless(TRACKER) && onlyAdds(tool, input) ? ALLOW : refuse("delete");
      }
      const profile = run.type === "apply" ? PROFILE_FILES.find((file) => place.rel === caseless(file)) : undefined;
      if (profile !== undefined) return profileChange(tool, input, profile, request.id, run);
      return kind === "results" ? ALLOW : kind ? refuse(kind) : ASK;
    }
    case "WebFetch":
    case "WebSearch":
    case "Skill":
    case "Agent":
    // Asking does nothing by itself: the run waits for the owner, whose answer reaches Claude only as a message.
    case "AskUserQuestion":
      return ALLOW;
    case "Bash":
      return decideCommand(text(input.command) ?? "", cwd, folder, run);
  }
  if (tool.startsWith("Task")) return ALLOW;
  if (tool.startsWith("mcp__")) return refuse("gmail");
  return ASK;
}

/**
 * Every part of a shell command is judged first, and any refusal stands; a never or phase refusal in any part is given
 * over an unlisted program in another. Then what is allowed: a command whose every part is a `cd` or a part judgePart
 * allows (removing a draft's build files), with at least one such part; or the posting read readsPosting names, which
 * is two parts piped. Everything else is asked. The plain commands that need no question are approved by the folder's
 * own settings before they reach the prompt.
 */
function decideCommand(command: string, cwd: string, folder: string, run: PolicyRun): Decision {
  const parts = simpleCommands(command);
  if (!parts) return refuse("shell", UNREADABLE);
  let at = cwd;
  let unlisted = false;
  let allowed = 0;
  let moves = 0;
  for (const part of parts) {
    const verdict = judgePart(part, at, folder, run);
    if (typeof verdict === "string") {
      at = verdict;
      moves++;
    } else if (verdict === ALLOW) allowed++;
    else if (verdict === UNLISTED) unlisted = true;
    else if (verdict) return verdict;
  }
  if (unlisted) return UNLISTED;
  if (allowed > 0 && allowed + moves === parts.length) return ALLOW;
  return readsPosting(parts, cwd, folder) ? ALLOW : ASK;
}

/**
 * Whether a command is AI Job Search reading a posting: a portal CLI's `detail` for one web address, piped once into
 * the posting guard, `bun run .agents/skills/<portal>/cli/src/cli.ts detail <url> [--format plain] | python
 * tools/posting_guard.py --text [--json]`, by relative or full path. That is "reading and scoring postings" in
 * PRD-release-2.md's table, which needs no question (#97); the folder's settings could approve a pipe only by matching
 * its text. Exactly this shape: nothing in front, no redirects (not even `2>&1`), no wildcards, no other options. Only
 * asked after judgePart found nothing to refuse in either part.
 */
function readsPosting(parts: SimpleCommand[], cwd: string, folder: string): boolean {
  if (parts.length !== 2 || !parts[1]!.piped) return false;
  if (parts.some(({ words, redirects, streamsMoved }) => redirects.length || streamsMoved || words.some((word) => word.glob))) return false;
  const [fetching, guarding] = parts.map(({ words }) => words) as [Word[], Word[]];
  const script = (words: Word[]) => {
    const own = ownScript(words, cwd, folder);
    return own ? { at: locate(own.text, cwd, folder)?.rel, after: words.slice(words.indexOf(own) + 1).map((word) => word.text) } : null;
  };

  const cli = script(fetching);
  if (!cli || !PORTAL_CLI.test(cli.at ?? "")) return false;
  const [subcommand, url, ...format] = cli.after;
  if (subcommand !== "detail" || !/^https?:\/\//i.test(url ?? "")) return false;
  if (![[], ["--format", "plain"], ["--format=plain"]].some((allowed) => JSON.stringify(allowed) === JSON.stringify(format))) return false;

  // A bare python, so ownScript found the guard straight after it.
  const python = guarding[0]!.text;
  const checked = script(guarding);
  if (/[\\/]/.test(python) || !isProgram(programName(python), "python") || checked?.at !== caseless(POSTING_GUARD)) return false;
  const options = new Set(checked.after);
  return options.size === checked.after.length && options.has("--text") && [...options].every((option) => option === "--text" || option === "--json");
}

/**
 * The script word when a command runs one of AI Job Search's own scripts plainly, or null. Plainly means the script
 * comes first: as the program (`./tools/x.py`), straight after a bare python, node or bun (`python tools/x.py`), or
 * a portal's CLI straight after bun or `bun run` (`bun run .agents/skills/<portal>/cli/src/cli.ts`). A run can't
 * change any of these files. Full paths into the folder count, as `locate` places them.
 */
function ownScript([program, ...args]: Word[], cwd: string, folder: string): Word | null {
  const rel = (word: Word | undefined) => (word && /[\\/]/.test(word.text) ? locate(word.text, cwd, folder)?.rel : undefined);
  const inTools = (word: Word | undefined) => !!rel(word)?.startsWith(caseless("tools/"));
  const portalCli = (word: Word | undefined) => PORTAL_CLI.test(rel(word) ?? "");
  if (!program) return null;
  if (inTools(program)) return program;
  const name = programName(program.text);
  if (/[\\/]/.test(program.text) || !INTERPRETERS.some((listed) => isProgram(name, listed))) return null;
  if (inTools(args[0])) return args[0]!;
  if (!isProgram(name, "bun")) return null;
  if (portalCli(args[0])) return args[0]!;
  return args[0]?.text === "run" && portalCli(args[1]) ? args[1]! : null;
}

/**
 * Whether a command removes only what building a draft's PDFs left: after Draft it, `rm` (bare, with no option or only
 * `-f`) naming one or more files with a BUILD_EXTENSIONS ending straight inside a DRAFT_FOLDERS folder, with no
 * wildcards and no redirects. Every other `rm` stays never allowed.
 */
function cleansBuild({ words, redirects, streamsMoved }: SimpleCommand, cwd: string, folder: string, run: PolicyRun): boolean {
  const [program, ...args] = words;
  if (!run.drafting || program?.text !== CLEANUP_PROGRAM || redirects.length || streamsMoved || words.some((word) => word.glob)) return false;
  const paths = args.filter(({ text }) => text !== "-f");
  if (paths.length === 0 || paths.some(({ text }) => text.startsWith("-"))) return false;
  return paths.every(({ text }) => {
    const rel = locate(text, cwd, folder)?.rel.split("/");
    return rel?.length === 2 && DRAFT_FOLDERS.some((name) => rel[0] === caseless(name)) && BUILD_EXTENSIONS.some((ext) => rel[1]!.endsWith(`.${caseless(ext)}`));
  });
}

/**
 * What an Apply run's Edit or Write of a profile file gets: refused unless it only adds (one Edit whose new text keeps
 * the text it replaces); then allowed when it is exactly the change the owner approved, never allowed when it differs
 * from one still waiting to be made, and otherwise proposed to the owner. A spent approval allows only the call it
 * was spent on; the next change is proposed afresh.
 */
function profileChange(tool: string, input: Record<string, unknown>, file: string, id: string, run: PolicyRun): Decision {
  if (!onlyAdds(tool, input) || input.replace_all === true) return refuse("records", PROFILE_ADD_ONLY);
  return approvedOrProposed({ file, old: input.old_string as string, new: input.new_string as string }, id, run);
}

/**
 * A change, once its own rules have let it through: allowed when it is exactly the change the owner approved (its place
 * included) and the approval is unused or was used on this call; never allowed when it differs from an approval still
 * waiting to be made; otherwise proposed to the owner.
 */
function approvedOrProposed(change: ProfileChange, id: string, run: PolicyRun): Decision {
  const { approved } = run;
  if (approved) {
    const same = approved.change.file === change.file && approved.change.place === change.place && approved.change.old === change.old && approved.change.new === change.new;
    if (same && (approved.use === null || approved.use === id)) return { verdict: "allow", spends: true };
    if (approved.use === null) return refuse("framework", ONLY_APPROVED);
  }
  return { verdict: "propose", change };
}

/**
 * What a run with places may do (a Remember run, and a My profile change run): Read inside one of its places that is
 * there now, with an offset and limit within its lines, and Edits inside them, each proposed to the owner (ruleChange).
 * Everything else is never allowed, AskUserQuestion included, so there is no chat, and so is every place that isn't
 * the run's. The places are found in the files as they are now (readPlace), never as Claude was told.
 */
function decidePlaces({ tool, input, cwd, id }: ToolRequest, folder: string, run: PolicyRun, places: readonly RulePlace[]): Decision {
  const at = typeof input.file_path === "string" ? ruleFile(input.file_path, cwd || folder, folder, places) : undefined;
  if (tool === "Read") {
    const { offset, limit } = input;
    const whole = (n: unknown): n is number => Number.isInteger(n) && (n as number) > 0;
    if (at === undefined || !whole(offset) || !whole(limit)) return refuse("outside", REMEMBER_READS);
    const last = offset + limit - 1;
    const inside = placesIn(folder, at, places).some(({ section }) => offset >= section.firstLine && last <= section.lastLine);
    return inside ? ALLOW : refuse("outside", REMEMBER_READS);
  }
  if (tool === "Edit") return at === undefined ? refuse("framework", RULE_INSIDE) : ruleChange(input, at, id, folder, run, places);
  return refuse("framework", REMEMBER_ONLY);
}

/** Which of these places' files a path is, really there (as readPlace finds it), or undefined. */
function ruleFile(path: string, cwd: string, folder: string, places: readonly RulePlace[]): string | undefined {
  const place = locate(path, cwd, folder);
  return place ? filesOf(places).find((file) => place.rel === caseless(file)) : undefined;
}

/** Those of these places in this file that are there now. */
const placesIn = (folder: string, file: string, places: readonly RulePlace[]) =>
  RULE_PLACE_KEYS.filter((place) => places.includes(place) && RULE_PLACES[place].file === file).flatMap((place) => {
    const found = readPlace(folder, place);
    return found ? [{ place, ...found }] : [];
  });

/**
 * An Edit in a run with places: one plain Edit (not every match) whose old_string is in the file once, as it is now,
 * inside one of the run's places there now, the innermost when one place is inside another, that stays inside it
 * (placeEdit). Then, in a Remember run, it is the owner's to approve, once (approvedOrProposed); a proposal is never
 * allowed when the run has suggested the same change before, whatever became of it (so a declined change, or a spent
 * approval, comes back as a refusal), or when the run has made MAX_SUGGESTIONS suggestions already. A change run's is
 * proposed, to be held with the others, unless the run holds one for that place already.
 */
function ruleChange(input: Record<string, unknown>, file: string, id: string, folder: string, run: PolicyRun, places: readonly RulePlace[]): Decision {
  const { old_string: old, new_string: next } = input;
  if (typeof old !== "string" || old === "" || typeof next !== "string" || input.replace_all === true) return refuse("framework", RULE_INSIDE);
  // Compared as readPlace gives the text, with Windows line endings folded; the change keeps Claude's own strings.
  const [was, will] = [fold(old), fold(next)];
  const there = placesIn(folder, file, places);
  const text = there[0]?.text;
  const at = text?.indexOf(was) ?? -1;
  const inside = there.filter(({ section }) => at !== -1 && at >= section.headingStart && at + was.length <= section.end);
  const found = inside.sort((a, b) => b.section.headingStart - a.section.headingStart)[0];
  if (!found) return refuse("framework", RULE_INSIDE);
  if (placeEdit(text!, found.place, was, will) === null) return refuse("framework", RULE_PLACES[found.place].line ? LINES_INSIDE : RULE_INSIDE);
  const change = { file, place: found.place, old, new: next };
  if (run.type === "change") return run.change?.edits.some(({ place }) => place === found.place) ? refuse("framework", ONE_PER_PLACE) : { verdict: "propose", change };
  const decision = approvedOrProposed(change, id, run);
  if (decision.verdict !== "propose") return decision;
  const same = ({ change }: { change: ProfileChange }) => change.file === file && change.place === found.place && fold(change.old) === was && fold(change.new) === will;
  if (run.suggestions.some(same)) return refuse("framework", SUGGESTED_BEFORE);
  if (run.suggestions.length >= MAX_SUGGESTIONS) return refuse("framework", NO_MORE);
  return decision;
}

/**
 * A file's text (line endings folded) with one change made inside one place, both strings folded too; null when the
 * change wouldn't stay there. `was` must be found once in the whole text, inside the place as the text holds it. In a
 * section, the change may begin with its heading line only if `will` begins with the same line; otherwise neither may
 * hold a heading line. In a run of lines (`line`), every line the change touches, taken whole, must still be such a
 * line afterwards, none empty and none a heading. Either way a change ending a line keeps ending one, so nothing joins
 * what follows. The one rule of what a change to a place may be: the policy judges each Edit by it, and the save after
 * Approve makes each held edit with it (profileChange.ts).
 */
export function placeEdit(text: string, place: RulePlace, was: string, will: string): string | null {
  const section = findPlace(text, place);
  const at = text.indexOf(was);
  if (!section || was === "" || at === -1 || text.indexOf(was, at + 1) !== -1) return null;
  const end = at + was.length;
  if (at < section.headingStart || end > section.end || (was.endsWith("\n") && !will.endsWith("\n"))) return null;
  const changed = text.slice(0, at) + will + text.slice(end);
  const { line } = RULE_PLACES[place];
  if (line) {
    // The lines touched, whole: from the start of the first to the end of the last, as they read after the change.
    const from = text.lastIndexOf("\n", at - 1) + 1;
    const after = was.endsWith("\n") ? end : text.indexOf("\n", end) === -1 ? text.length : text.indexOf("\n", end) + 1;
    const lines = changed.slice(from, after + will.length - was.length).split("\n");
    if (lines.at(-1) === "") lines.pop();
    return lines.every((one) => one.trim() !== "" && line.test(one) && !HEADING_LINE.test(one)) ? changed : null;
  }
  const { headingStart, bodyStart } = section;
  // The heading line without its line ending, which may be where the change starts (as in an empty section).
  const heading = text.slice(headingStart, bodyStart).replace(/\n$/, "");
  const rest = (part: string) => (at < bodyStart ? part.slice(heading.length) : part);
  const keepsHeading = at >= bodyStart || (at === headingStart && was.startsWith(heading) && will.startsWith(heading) && /^(\n|$)/.test(rest(will)));
  return keepsHeading && !HEADING_LINE.test(rest(was)) && !HEADING_LINE.test(rest(will)) ? changed : null;
}

/**
 * A Markdown heading line, anywhere in a passage: a `#` heading, or a line of only `=` or `-` that would underline the
 * line above it into a heading. A thematic break of dashes is refused with it.
 */
const HEADING_LINE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|=+[ \t]*$|-+[ \t]*$)/m;

/** Text with Windows line endings made `\n`, as the rule files are compared and their sections found. */
export const fold = (text: string) => text.replaceAll("\r\n", "\n");

/**
 * Where a section is in a file's text, its line endings folded (fold): its heading line (`##` to `####`) whose text, trimmed and without a closing run
 * of `#`, matches `heading`, up to the next heading of the same or a higher level, or the end. Character offsets of the
 * heading's start, the line after it and the end; and the 1-based numbers of its first line (the heading) and its last.
 * Null when no heading matches, or more than one does.
 */
export function findSection(text: string, heading: RegExp): { headingStart: number; bodyStart: number; end: number; firstLine: number; lastLine: number } | null {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  const starts: number[] = [];
  lines.reduce((offset, line) => (starts.push(offset), offset + line.length + 1), 0);
  const matches = lines.flatMap((line, i) => {
    const m = /^ {0,3}(#{2,4})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    return m && heading.test(m[2]!.trim()) ? [i] : [];
  });
  if (matches.length !== 1) return null;
  const first = matches[0]!;
  const own = headingLevel(lines[first]!);
  const next = lines.findIndex((line, i) => i > first && headingLevel(line) > 0 && headingLevel(line) <= own);
  const after = next === -1 ? lines.length : next;
  return {
    headingStart: starts[first]!,
    bodyStart: Math.min(text.length, starts[first]! + lines[first]!.length + 1),
    end: next === -1 ? text.length : starts[next]!,
    firstLine: first + 1,
    lastLine: after,
  };
}

/** A markdown heading line's level, `#` to `######`; 0 for any other line. The one rule of what a heading is. */
const headingLevel = (line: string) => /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(line)?.[1]!.length ?? 0;

/**
 * The `##` parts of a file's text, line endings folded: each heading's text (trimmed, without a closing run of `#`) and
 * its body as written, blank lines at its ends taken off, up to the next `#` or `##` heading or the end. Text before the
 * first `##` is no part, and neither is a `##` with no text.
 */
export function sectionsOf(text: string): { heading: string; body: string }[] {
  const parts: { heading: string; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const level = headingLevel(line);
    // A `#` heading ends the part before it and starts none (its heading is empty, so it is dropped below).
    if (level === 1 || level === 2) parts.push({ heading: level === 1 ? "" : line.trim().replace(/^##\s*/, "").replace(/(?:\s+#+)?$/, ""), lines: [] });
    else parts.at(-1)?.lines.push(line);
  }
  return parts
    .filter(({ heading }) => heading !== "")
    .map(({ heading, lines }) => ({ heading, body: lines.join("\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd() }));
}

/**
 * A file inside `folder` as it is now, exactly as stored: where it really is, its raw text, and its version (the
 * SHA-256 of that text, which any change to it, line endings included, changes); or why not: nothing there
 * ("missing"), not a regular file really there, with no link or junction on the way, or not read ("notReadable"), or
 * larger than MAX_FILE_BYTES ("tooLarge"). Read-only. Every reader of the owner's job-search files, and the one writer
 * (writeFolderFile in folderWrites.ts), goes through this.
 */
export function readFolderRaw(folder: string, file: string): { real: string; raw: string; version: string } | { problem: FileProblem } {
  // The guard is one comparison, as in checkDocument: the part inside the folder `locate` finds equals the path as
  // written only when no link or junction is on the way. Add no string checks beside it.
  const at = locate(file, folder, folder);
  if (!at || at.rel !== caseless(file)) return { problem: "notReadable" };
  try {
    const stat = statSync(at.real, { throwIfNoEntry: false });
    if (!stat) return { problem: "missing" };
    if (!stat.isFile()) return { problem: "notReadable" };
    if (stat.size > MAX_FILE_BYTES) return { problem: "tooLarge" };
    const raw = readFileSync(at.real, "utf8");
    return { real: at.real, raw, version: createHash("sha256").update(raw).digest("hex") };
  } catch (err) {
    console.error(`JobSleuth couldn't read ${at.real}:`, err);
    return { problem: "notReadable" };
  }
}

/** A file inside `folder` as it is now (readFolderRaw): its text, line endings folded, and its version; or why not. */
export function readFolderFile(folder: string, file: string): { text: string; version: string } | { problem: FileProblem } {
  const read = readFolderRaw(folder, file);
  return "problem" in read ? read : { text: fold(read.raw), version: read.version };
}

type Section = NonNullable<ReturnType<typeof findSection>>;

/**
 * Where one of the RULE_PLACES is in its file's text, line endings folded: its section (findSection), or for a run of
 * lines (`line`), those lines in the section, in the same shape, with no heading of its own (headingStart and bodyStart
 * are where the lines start). Null when it isn't there, or is there twice.
 */
export function findPlace(text: string, place: RulePlace): Section | null {
  const { heading, line } = RULE_PLACES[place];
  const section = findSection(text, heading);
  if (!section || !line) return section;
  const lines = text.slice(section.bodyStart, section.end).split("\n");
  /** Each unbroken run of matching lines, as its first and last line's index in the section's body. */
  const runs: [number, number][] = [];
  lines.forEach((one, i) => {
    if (!line.test(one) || HEADING_LINE.test(one)) return;
    const last = runs.at(-1);
    if (last && last[1] === i - 1) last[1] = i;
    else runs.push([i, i]);
  });
  if (runs.length !== 1) return null;
  const [first, last] = runs[0]!;
  const offset = (i: number) => section.bodyStart + lines.slice(0, i).reduce((sum, one) => sum + one.length + 1, 0);
  const start = offset(first);
  const end = Math.min(text.length, offset(last + 1));
  // The section's body starts on the line after its heading.
  return { headingStart: start, bodyStart: start, end, firstLine: section.firstLine + 1 + first, lastLine: section.firstLine + 1 + last };
}

/**
 * One of the RULE_PLACES as its file is now inside `folder` (readFolderFile): the file's text and where the place is
 * in it (findPlace); null when the file can't be read or the place isn't found. Read-only. The policy and the start of
 * a run with places both read through this.
 */
export function readPlace(folder: string, place: RulePlace): { text: string; section: Section } | null {
  const read = readFolderFile(folder, RULE_PLACES[place].file);
  if ("problem" in read) return null;
  const section = findPlace(read.text, place);
  return section && { text: read.text, section };
}

/** Whether a change takes nothing out of the file: an Edit whose new text keeps the text it replaces. */
function onlyAdds(tool: string, { old_string, new_string }: Record<string, unknown>): boolean {
  return tool === "Edit" && typeof old_string === "string" && old_string !== "" && typeof new_string === "string" && new_string.includes(old_string);
}

/**
 * The draft's files in the folder now (the tracker, the CVs and cover letters straight inside DRAFT_FOLDERS, and saved
 * postings), as `decide` places them: what choosing Draft it doesn't hand over to the run.
 */
export function draftFilesIn(folder: string): string[] {
  const names = (dir: string) => {
    try {
      return readdirSync(join(folder, dir));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
  };
  const paths = [
    TRACKER,
    ...DRAFT_FOLDERS.flatMap((dir) => names(dir).map((name) => `${dir}/${name}`)),
    ...names("documents/applications").map((dir) => `documents/applications/${dir}/job_posting.md`),
  ];
  return paths.filter((path) => existsSync(join(folder, path))).map(caseless).filter((rel) => protection(rel) === "draft");
}

/** A records refusal for writing a draft's files before Draft it, which in an Apply run says how to ask for it. */
const draftFirst = (run: PolicyRun) => refuse("records", run.type === "apply" ? DRAFT_FIRST : MESSAGES.records);

/**
 * A refusal for one simple command, the folder a `cd` moves to, ALLOW for removing a draft's build files (cleansBuild),
 * or null.
 */
function judgePart(part: SimpleCommand, cwd: string, folder: string, run: PolicyRun): Decision | string | null {
  const { words, redirects } = part;
  const [program, ...args] = words;
  /** A program off the list: refused whatever follows, which only decides whether it shows as never, phase or unlisted. */
  let unlisted = false;
  /** Whether it changes the files it names (WRITES_NAMED). */
  let writes = false;
  if (program) {
    if (program.glob) return refuse("shell", UNREADABLE);
    const name = programName(program.text);
    const bare = !/[\\/]/.test(program.text);
    if (bare && name === "cd") {
      const target = args[0]?.text;
      if (!target || target === "-" || args[0]!.glob || args.length > 1) return refuse("outside");
      const place = locate(target, cwd, folder);
      return place ? place.real : refuse("outside");
    }
    if (cleansBuild(part, cwd, folder, run)) return ALLOW;
    const own = ownScript(words, cwd, folder);
    if (own) {
      const scriptName = programName(own.text);
      if (DRAFT_SCRIPTS.includes(scriptName) && !run.drafting) return draftFirst(run);
      const after = words.slice(words.indexOf(own) + 1);
      for (const [writer, option] of WRITING_OPTIONS) {
        if (scriptName === writer && after.some((w) => isStartOf(w.text.split("=")[0]!, option))) return refuse("delete");
      }
    } else if (!bare) {
      // A program named by a path is never a reader, whatever it is called.
      return locate(program.text, cwd, folder) ? refuse("shell", RUNS_SAVED) : refuse("outside");
    } else if (!READERS.has(name)) {
      // What a wrapper in front would run is the first word after it that isn't an option or a number.
      const wrapped = args.findIndex((word) => !word.text.startsWith("-") && !/^[\d.]+[smhd]?$/.test(word.text));
      const covers = neverListed(words) ?? (wrapped === -1 ? undefined : neverListed(args.slice(wrapped)));
      if (covers) return refuse(covers);
      unlisted = true;
      writes = WRITES_NAMED.some(({ program, options }) => isProgram(name, program) && (!options || args.some(({ text }) => options.some((option) => text === option || text.startsWith(option.startsWith("--") ? `${option}=` : option)))));
    }
  }
  // A reader only reads its arguments, which must be inside the folder, including any part of a short-option word after
  // its first letter (`-f<path>`, `-uf<path>`). A program off the list that only reads may be given patterns (`sed
  // '/a/,/b/p'`), so for it a full path counts as outside only when it is there; one that writes is judged as Edit is.
  for (const word of args) {
    for (const path of pathsIn(word.text)) {
      const named = word.glob ? globBase(path) : path;
      const at = locate(named, cwd, folder);
      const sys = systemPath(named);
      if (!at && (!unlisted || writes || sys === null || !isAbsolute(sys) || existsSync(sys))) return refuse("outside");
      const kind = at && writes ? protection(at.rel) : null;
      if (kind && kind !== "results") return refuse(kind === "draft" ? "records" : kind);
    }
  }
  for (const { write, target } of redirects) {
    for (const path of pathsIn(target.text)) {
      if (target.glob) return refuse("shell", UNREADABLE);
      const at = locate(path, cwd, folder);
      if (!at) return refuse("outside");
      const kind = write ? protection(at.rel) : null;
      if (kind === "results") return refuse("shell", RUNS_SAVED);
      if (kind) return refuse(kind === "draft" ? "records" : kind);
    }
  }
  return unlisted ? UNLISTED : null;
}

/** What the never lists say a command would get round, by its program or one of the options REFUSED_OPTIONS names. */
function neverListed([program, ...args]: Word[]): Covers | undefined {
  const name = programName(program?.text ?? "");
  const listed = REFUSED_PROGRAMS.find(({ programs }) => programs.some((one) => isProgram(name, one)));
  const option = REFUSED_OPTIONS.find(({ program, options, anywhere }) => isProgram(name, program) && (anywhere ? args : args.slice(0, 1)).some((word) => options.includes(word.text)));
  return (listed ?? option)?.covers;
}

/**
 * Every path a word may name. JobSleuth can't know where a program splits a run of short options (`-uf<path>`,
 * `-sX<path>`, `-f…=…`), so for a word starting with one `-` every part after its first option letter counts: each
 * suffix from the third character on. A long option names its value after `=`; any other word is one path. Web addresses and
 * /dev/null are not paths.
 */
function pathsIn(text: string): string[] {
  const suffixes = Array.from({ length: Math.max(0, text.length - 2) }, (_, i) => text.slice(i + 2));
  const candidates = text.startsWith("--") ? (text.includes("=") ? [text.slice(text.indexOf("=") + 1)] : []) : text.startsWith("-") ? suffixes : [text];
  return candidates.filter((path) => path !== "" && path !== "/dev/null" && !/^https?:\/\//i.test(path));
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
export const caseless = (path: string) => (CASELESS ? path.toLowerCase() : path);

/**
 * Where a path really is, following `..`, links and junctions as the system would: its real path, and the part inside
 * the folder (with `/`, in lower case where case doesn't count). Null when it is outside the folder, or can't be told.
 */
export function locate(path: string, cwd: string, folder: string): { real: string; rel: string } | null {
  const p = systemPath(path);
  if (p === null) return null;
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

/**
 * A path as the system reads it, with Windows' `\\?\C:\...`, Git Bash's `/c/...` and `file:stream` made plain. Null for
 * one that is outside and must not be looked up: `~`, a network share (that would reach the network) and a path
 * relative to a drive's own folder.
 */
function systemPath(path: string): string | null {
  let p = path;
  if (p.startsWith("~")) return null;
  if (process.platform === "win32") {
    if (/^[\\/]{2}/.test(p) && !/^[\\/]{2}[?.][\\/][A-Za-z]:/.test(p)) return null; // a network share
    p = p.replace(/^[\\/]{2}[?.][\\/]/, ""); // \\?\C:\...
    p = p.replace(/^\/([A-Za-z])(?=\/|$)/, "$1:"); // Git Bash's /c/...
    if (/^[A-Za-z]:(?![\\/])/.test(p)) return null; // relative to a drive's own folder
    const stream = p.indexOf(":", /^[A-Za-z]:/.test(p) ? 2 : 0); // file:stream is the file
    if (stream !== -1) p = p.slice(0, stream);
  }
  return p;
}

/** The real path of something that exists, the path itself when nothing is there, or null for a link that goes nowhere. */
function realPath(path: string): string | null {
  try {
    return realpathSync.native(path);
  } catch (err) {
    // A name too long for the system can't be a file: it reads as one that doesn't exist, as on Windows.
    if ((err as NodeJS.ErrnoException).code === "ENAMETOOLONG") return path;
    try {
      if (!existsSync(path) && lstatSync(path, { throwIfNoEntry: false })) return null; // a broken link
    } catch {
      return null;
    }
    return path;
  }
}

/**
 * What a path inside the folder is, for changing it: one of a draft's files (which only Edit and Write may change, and
 * only after Draft it; a shell command never), the other records and the profile files (not allowed yet, but as the
 * profile approval lets Edit), never, a results folder, or nothing special.
 */
function protection(rel: string): Covers | "draft" | "results" | null {
  const is = (name: string) => rel === caseless(name);
  const under = (folderName: string) => is(folderName) || rel.startsWith(`${caseless(folderName)}/`);
  const [top, file, ...deeper] = rel.split("/");
  if (is(TRACKER) || POSTING_FILE.test(rel)) return "draft";
  if (file !== undefined && !deeper.length && DRAFT_FOLDERS.some((name) => top === caseless(name)) && DRAFT_EXTENSIONS.some((ext) => file.endsWith(`.${caseless(ext)}`))) return "draft";
  if (RECORD_FOLDERS.some(under) || PROFILE_FILES.some(is)) return "records";
  const name = rel.split("/").pop()!;
  const named = (file: string) => (file.endsWith(".*") ? name.startsWith(caseless(file.slice(0, -1))) : name === caseless(file));
  if (FRAMEWORK_FOLDERS.some(under) || FRAMEWORK_FILES.some(named) || SCRIPT_EXTENSIONS.some((ext) => name.endsWith(`.${ext}`))) return "framework";
  if (RESULTS_FOLDERS.some(under)) return "results";
  return null;
}
