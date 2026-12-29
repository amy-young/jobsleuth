import type { RunType } from "../shared/run";
import { hookSettings, type Relay } from "./permissionPrompt";
import {
  APPROVED_CHANGES,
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

/**
 * What stays denied inside a framework folder that holds a file the run may change with the owner's approval: Claude
 * Code's own settings, commands, agents and hooks there. None is a folder above such a file; a rule that matches a
 * folder denies everything below it.
 */
const DENIED_INSIDE = ["settings*", "commands/**", "agents/**", "hooks/**"];

/**
 * The deny rules a run of this type starts with. Claude Code applies them before the hook, so none may cover a file
 * this type may change with the owner's approval (APPROVED_CHANGES: Apply's profile files, Remember's rule files, a My
 * profile change run's, CLAUDE.md among them, of which the hook allows only the Candidate Profile's location lines) or a
 * folder above one: the hook could never propose that change. Such a file's framework folder is denied only at
 * DENIED_INSIDE, and the hook, runPolicy.ts, is the wall below it: it proposes those changes, allows only the one
 * approved, and refuses every other file there as never. Once the owner has chosen Draft it (`drafting`), the rules
 * against changing the tracker and the record folders, and against `rm`, are left out likewise: the hook then allows
 * only what the drafting approval names there.
 */
export function denyRules(type: RunType, drafting: boolean): { covers: Covers; rule: string }[] {
  const changes = APPROVED_CHANGES[type];
  // What other run types may change with the owner's approval, this one may not: denied by name.
  const others = [...new Set(Object.values(APPROVED_CHANGES).flat())].filter((file) => !changes.includes(file));
  const frameworkFolder = (folder: string) => (changes.some((file) => file.startsWith(`${folder}/`)) ? DENIED_INSIDE.map((inside) => `${folder}/${inside}`) : [`${folder}/**`]);
  return [
    // CLAUDE.md is left out only where this type may change part of it (a My profile change run's location lines).
    ...deny("framework", changing(...FRAMEWORK_FOLDERS.flatMap(frameworkFolder), ...FRAMEWORK_FILES.filter((file) => !changes.includes(file)))),
    ...deny("framework", changing(...SCRIPT_EXTENSIONS.map((ext) => `*.${ext}`))),
    ...deny("records", changing(...(drafting ? [] : [TRACKER, ...RECORD_FOLDERS.map((folder) => `${folder}/**`)]), ...others.filter((file) => PROFILE_FILES.includes(file)))),
    ...deny("framework", changing(...others.filter((file) => !PROFILE_FILES.includes(file) && !FRAMEWORK_FILES.includes(file)))),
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
/**
 * A Remember run, and a My profile change run, read named places and propose Edits; their policy (runPolicy.ts) refuses
 * everything else anyway. An Add a job run reads its posting only through the posting check (READ_ANY_POSTING or
 * READ_POSTING, or READ_PASTED for pasted text), so it has no web tools, and no Agent to read one for it.
 */
const TOOLS: Record<RunType, string[]> = {
  rank: RUN_TOOLS,
  scrape: RUN_TOOLS,
  apply: RUN_TOOLS,
  remember: ["Read", "Edit"],
  change: ["Read", "Edit"],
  add: RUN_TOOLS.filter((tool) => !["Agent", "WebFetch", "WebSearch"].includes(tool)),
};

/** Where a /rank run keeps its scores while it works. */
export const RANK_RESULTS = "job_scraper/rank-results.json";

/** Where an /add-job run keeps the job it adds, and then its score, while it works. */
export const ADD_JOB_FILES = ["job_scraper/add-job.json", "job_scraper/add-job-score.json"];

/**
 * What each run type may do unasked, beside what the project's own settings allow. Find jobs saves in job_scraper/,
 * which the policy allows without a question.
 */
const ALLOW: Record<RunType, string[]> = {
  rank: ["WebFetch", "WebSearch", ...changing(RANK_RESULTS)],
  scrape: ["WebFetch", "WebSearch"],
  apply: ["WebFetch", "WebSearch"],
  remember: [],
  change: [],
  add: changing(...ADD_JOB_FILES),
};

export function runTools(type: RunType): string {
  return TOOLS[type].join(",");
}

/**
 * Claude Code's settings for a run of this type, with the hook that reaches this run's policy through `relay`, and
 * whether the owner has chosen Draft it.
 */
export function runSettings(type: RunType, relay: Relay, drafting: boolean) {
  return {
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      deny: denyRules(type, drafting).map(({ rule }) => rule),
      allow: ALLOW[type],
    },
    hooks: hookSettings(relay),
  };
}
