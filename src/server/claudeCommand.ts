import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { RunType } from "../shared/run";
import { RANK_RESULTS, runSettings, runTools } from "./runRules";

// How Claude Code is started: which program, with which arguments, in which environment.

/**
 * The start of the argument list for the Claude Code program CLAUDE_PATH names (`claude` when unset), or a sentence
 * saying why there is none. A path is taken from JobSleuth's own folder; a bare name is looked up on the PATH.
 */
export function claudeProgram(setting: string | undefined): string[] | string {
  const name = setting || "claude";
  const path = /[\\/]/.test(name) ? resolve(name) : Bun.which(name);
  if (!path || !existsSync(path)) return `Claude Code wasn't found (${name}).`;
  // Windows hands these to a shell, which reads the arguments as commands of its own.
  if (/\.(cmd|bat|ps1)$/i.test(path)) return `JobSleuth can't start Claude Code from a script file (${path}). Set CLAUDE_PATH to its program.`;
  // The stand-in. Bun would otherwise read a .env file out of the job-search folder.
  if (/\.(ts|js|mjs)$/i.test(path)) return [process.execPath, "--no-env-file", path];
  return [path];
}

/**
 * The environment Claude Code gets: this one without API keys, or anything that would send a run to a paid API, so it
 * uses the owner's own sign-in; without the marks of a Claude Code session JobSleuth was itself started in; and
 * without the account's connected services.
 */
export function claudeEnv(env: Record<string, string | undefined>): Record<string, string | undefined> {
  const dropped = /_API_KEY$|_AUTH_TOKEN$|^ANTHROPIC_|^CLAUDE_CODE_USE_|^AWS_BEARER_TOKEN_BEDROCK$|^CLAUDECODE$|^CLAUDE_CODE_ENTRYPOINT$/i;
  const kept = Object.entries(env).filter(([name]) => !dropped.test(name));
  return { ...Object.fromEntries(kept), ENABLE_CLAUDEAI_MCP_SERVERS: "false" };
}

/** Help for Claude to work within the rules. It protects nothing: the rules in runRules.ts do that. */
const ADVICE: Record<RunType, string> = {
  rank:
    "Run one shell command at a time; do not join commands together. " +
    `Keep temporary files inside this folder, and write scoring results to ${RANK_RESULTS}. ` +
    "If something is refused, carry on without it.",
};

/** The arguments after the program. The command itself is not among them: it goes in through standard input. */
export function claudeArgs(type: RunType): string[] {
  return [
    "-p",
    ...["--output-format", "stream-json"],
    "--verbose",
    ...["--permission-mode", "default"],
    ...["--permission-prompts", "none"],
    ...["--setting-sources", "project"],
    "--strict-mcp-config",
    ...["--tools", runTools(type)],
    ...["--settings", JSON.stringify(runSettings(type))],
    ...["--append-system-prompt", ADVICE[type]],
  ];
}
