import type { RunType } from "../shared/run";
import { hookSettings, type Relay } from "./permissionPrompt";
import {
  CLEANUP_PROGRAM,
  type Covers,
  FRAMEWORK_FILES,
  FRAMEWORK_FOLDERS,
  PROFILE_FILES,
  RECORD_FOLDERS,
  REFUSED_OPTIONS,
  REFUSED_PROGRAMS,
  SCRIPT_EXTENSIONS,
  TRACKER,
  WRITING_OPTIONS,
} from "./runPolicy";

// What a run may do, as Claude Code's own permission settings, made from the lists in runPolicy.ts. claudeCommand.ts
// passes them at the start of every run. These are the first of three layers: Claude Code applies a deny rule before
// anything else, so nothing the project's own settings allow gets past it. Rules on shell commands match the
// command's text, so they are not a wall by themselves; the hook (permissionPrompt.ts) puts every tool call to
// runPolicy.ts as well, the project's approved commands included.

export type { Covers };

const deny = (covers: Covers, rules: string[]) => rules.map((rule) => ({ covers, rule }));
/** Rules against changing files. A bare path matches at any depth, and an Edit rule also covers Write. */
const changing = (...paths: string[]) => paths.map((path) => `Edit(${path})`);

/** The framework folders that hold a profile file. */
const PROFILE_FOLDERS = FRAMEWORK_FOLDERS.filter((folder) => PROFILE_FILES.some((file) => file.startsWith(`${folder}/`)));

/**
 * The deny rules a run starts with. Once the owner has chosen Draft it (`drafting`), the rules against changing the
 * tracker and the record folders, and against `rm`, are left out: Claude Code would refuse the draft's files and the
 * cleanup of its build files by them before asking the hook. The hook, runPolicy.ts, is then the wall for what they
 * covered, and allows only what the drafting approval names there. While the owner's approval of a profile change
 * waits to be made (`approving`), the rules against the profile files are left out, and a framework folder holding
 * one is denied only straight inside it (its own settings), not below: the hook is then the wall there, and allows
 * only the approved change. Every other framework rule stays.
 */
export function denyRules(drafting: boolean, approving = false): { covers: Covers; rule: string }[] {
  const frameworkFolder = (folder: string) => (approving && PROFILE_FOLDERS.includes(folder) ? `${folder}/*` : `${folder}/**`);
  return [
    ...deny("framework", changing(...FRAMEWORK_FOLDERS.map(frameworkFolder), ...FRAMEWORK_FILES)),
    ...deny("framework", changing(...SCRIPT_EXTENSIONS.map((ext) => `*.${ext}`))),
    ...deny("records", changing(...(drafting ? [] : [TRACKER, ...RECORD_FOLDERS.map((folder) => `${folder}/**`)]), ...(approving ? [] : PROFILE_FILES))),
    // A program by name, as a .exe, and by a path.
    ...REFUSED_PROGRAMS.flatMap(({ covers, programs }) =>
      deny(covers, programs.filter((name) => !drafting || name !== CLEANUP_PROGRAM).flatMap((name) => [`Bash(${name} *)`, `Bash(${name}.exe *)`, `Bash(*/${name} *)`])),
    ),
    ...REFUSED_OPTIONS.flatMap(({ covers, program, options, anywhere }) =>
      deny(covers, options.map((option) => (anywhere ? `Bash(${program} *${option}*)` : `Bash(${program} ${option} *)`))),
    ),
    // Each takes the start of the option that names the file (`--o` for `--out`), because Python accepts one cut short.
    ...deny("delete", WRITING_OPTIONS.map(([script, option]) => `Bash(*${script}*${option.slice(0, 3)}*)`)),
    // claude.ai's connectors. Not `mcp__*`, which would also take away JobSleuth's own permission prompt tool; the hook
    // refuses every other MCP call.
    ...deny("gmail", ["mcp__claude_ai_*"]),
  ];
}

/** The tools each run type has. A list of what exists, so a tool Claude Code adds later does not arrive by itself. */
const RUN_TOOLS = ["Agent", "AskUserQuestion", "Bash", "Edit", "Glob", "Grep", "Read", "Skill", "WebFetch", "WebSearch", "Write"];
/** A Remember run reads named sections and proposes one Edit; its policy (runPolicy.ts) refuses everything else anyway. */
const TOOLS: Record<RunType, string[]> = { rank: RUN_TOOLS, scrape: RUN_TOOLS, apply: RUN_TOOLS, remember: ["Read", "Edit"] };

/** Where a Rank run keeps its scores while it works. */
export const RANK_RESULTS = "job_scraper/rank-results.json";

/**
 * What each run type may do unasked, beside what the project's own settings allow. Find jobs saves in job_scraper/,
 * which the policy allows without a question.
 */
const ALLOW: Record<RunType, string[]> = {
  rank: ["WebFetch", "WebSearch", ...changing(RANK_RESULTS)],
  scrape: ["WebFetch", "WebSearch"],
  apply: ["WebFetch", "WebSearch"],
  remember: [],
};

export function runTools(type: RunType): string {
  return TOOLS[type].join(",");
}

/**
 * Claude Code's settings for a run of this type, with the hook that reaches this run's policy through `relay`,
 * whether the owner has chosen Draft it, and whether an approved profile change waits to be made.
 */
export function runSettings(type: RunType, relay: Relay, drafting: boolean, approving = false) {
  return {
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      deny: denyRules(drafting, approving).map(({ rule }) => rule),
      allow: ALLOW[type],
    },
    hooks: hookSettings(relay),
  };
}
