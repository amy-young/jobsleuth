import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { cleanLine, type QuestionItem, RUN_TYPES, type RunType } from "../shared/run";
import { BUN_IN_FOLDER, promptArgs, type Relay } from "./permissionPrompt";
import { RANK_RESULTS, runSettings, runTools } from "./runRules";

// How a run's programs are started: Claude Code, with which arguments and in which environment, and the Python that
// runs AI Job Search's exporter afterwards.

/** AI Job Search's exporter, run in the job-search folder with no arguments. Its being there marks such a folder. */
export const EXPORTER = "tools/export_snapshot.py";

/** Why a setting names no program JobSleuth can start: there is none (`name` as given), or it is a script file (`name` found). */
export type ProgramProblem = { problem: "missing" | "script"; name: string };

/**
 * The start of the argument list for the program a setting names (`fallback` when unset), or why there is none. A
 * path is taken from JobSleuth's own folder; a bare name is looked up on the PATH.
 */
function programFrom(setting: string | undefined, fallback: string): string[] | ProgramProblem {
  const name = setting || fallback;
  const path = /[\\/]/.test(name) ? resolve(name) : Bun.which(name);
  if (!path || !existsSync(path)) return { problem: "missing", name };
  // Windows hands these to a shell, which reads the arguments as commands of its own.
  if (/\.(cmd|bat|ps1)$/i.test(path)) return { problem: "script", name: path };
  // A stand-in, which Bun runs in the job-search folder.
  if (/\.(ts|js|mjs)$/i.test(path)) return [process.execPath, ...BUN_IN_FOLDER, path];
  return [path];
}

/** The Claude Code program CLAUDE_PATH names (`claude` when unset). */
export const claudeProgram = (setting: string | undefined) => programFrom(setting, "claude");

/** The Python program PYTHON_PATH names (`python` when unset), which runs the exporter. */
export const pythonProgram = (setting: string | undefined) => programFrom(setting, "python");

/**
 * The environment Claude Code gets: this one without API keys, or anything that would send a run to a paid API, so it
 * uses the owner's own sign-in; without the marks of a Claude Code session JobSleuth was itself started in; and
 * without the account's connected services.
 */
export function claudeEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  const dropped = /_API_KEY$|_AUTH_TOKEN$|^ANTHROPIC_|^CLAUDE_CODE_USE_|^AWS_BEARER_TOKEN_BEDROCK$|^CLAUDECODE$|^CLAUDE_CODE_ENTRYPOINT$/i;
  const kept = Object.entries(env).filter(([name]) => !dropped.test(name));
  // A request waiting on the owner says nothing for as long as they take; the default would end it after 30 minutes.
  return { ...Object.fromEntries(kept), ENABLE_CLAUDEAI_MCP_SERVERS: "false", CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "0" };
}

/** The owner starts runs from JobSleuth's buttons, so advice names those buttons, not the slash commands they stand for. */
export const BUTTONS =
  "The reader uses JobSleuth, where some AI Job Search commands are buttons. In anything you tell them, including your summary, " +
  `say the ${RUN_TYPES.scrape.name} button for /scrape or /job-scraper and the ${RUN_TYPES.rank.name} button for /rank, rather than naming those commands. ` +
  "A command with no button, such as /apply, can still be named as an AI Job Search command.";

const QUESTIONS =
  "If the owner needs to decide something, ask with AskUserQuestion. The run pauses until they answer, and their answer comes as your next message. ";

/** Help for Claude to work within the rules. It protects nothing: the rules in runRules.ts do that. */
const ADVICE: Record<RunType, string> = {
  rank:
    "Run one shell command at a time; do not join commands together, and do not use variables, substitutions or here-documents in them. " +
    `Keep temporary files inside this folder, and write scoring results to ${RANK_RESULTS}. ` +
    "If something is refused, carry on without it. " +
    QUESTIONS +
    BUTTONS,
  scrape:
    "Run one shell command at a time; do not join commands together, and do not use variables, substitutions or here-documents in them. " +
    "Save what you find where the job-scraper skill says, inside job_scraper/. " +
    "If something is refused, carry on without it. " +
    QUESTIONS +
    "Finish with a short summary of what you found. " +
    BUTTONS,
};

/**
 * The arguments after the program. The command itself is not among them: it goes in through standard input. `relay`
 * is where this run's hook and permission prompt tool reach JobSleuth. `resume` is the conversation to carry on, when
 * the owner has answered its question; everything else is the same as at the start.
 */
export function claudeArgs(type: RunType, relay: Relay, resume?: string): string[] {
  return [
    "-p",
    ...["--output-format", "stream-json"],
    "--verbose",
    ...["--permission-mode", "default"],
    ...["--setting-sources", "project"],
    "--strict-mcp-config",
    ...promptArgs(relay),
    ...["--tools", runTools(type)],
    ...["--settings", JSON.stringify(runSettings(type, relay))],
    ...["--append-system-prompt", ADVICE[type]],
    ...(resume ? ["--resume", resume] : []),
  ];
}

/**
 * What Claude is told the owner answered: one line, since the keeper passes on only the first, and starting with
 * JobSleuth's own words, so it is never read as a slash command. Each question is quoted with its answer.
 */
export function answerPrompt(items: QuestionItem[], answers: string[]): string {
  const pairs = items.map((item, i) => `“${cleanLine(item.question)}”: ${cleanLine(answers[i] ?? "")}.`);
  return `The owner answered your question. ${pairs.join(" ")} Carry on from where you stopped.`;
}
