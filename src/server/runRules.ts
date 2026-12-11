import type { RunType } from "../shared/run";

// What a run may do, as Claude Code's own permission settings. This is the one list; claudeCommand.ts passes it at the
// start of every run. Claude Code applies a deny rule before anything else, so nothing the project's own settings
// allow, and nothing a posting tells Claude, gets past it.
//
// Rules on shell commands match the command's text, so they are not a wall by themselves. The rest of it is that a
// command nothing allows is refused, only the tools in TOOLS exist, and both blocks on leaving the folder are on.

/** What each rule protects, by the rows of "What may happen without asking" in PRD-release-2.md. */
export type Covers =
  | "submit" // submitting an application, and other ways of sending something out
  | "email" // sending or drafting email
  | "gmail" // changing Gmail, and every other connected service
  | "delete" // deleting or overwriting the owner's files
  | "framework" // AI Job Search's own instructions, agents, tools and settings
  | "outside" // files outside the job-search folder
  | "records" // applications, the tracker and the profile
  | "shell"; // ways of running a command that the other rules would not see

const deny = (covers: Covers, rules: string[]) => rules.map((rule) => ({ covers, rule }));
/** Rules against a command, with any arguments. */
const commands = (...names: string[]) => names.map((name) => `Bash(${name} *)`);
/** Rules against changing files. A bare path matches at any depth, and an Edit rule also covers Write. */
const changing = (...paths: string[]) => paths.map((path) => `Edit(${path})`);
/**
 * Rules against having one of AI Job Search's scripts write to a file of the caller's choosing. Its settings allow the
 * scripts, so Claude Code would run them unasked, and its rules on Edit never see what a script writes. Each takes the
 * start of the option that names the file (`--o` for `--out`), because Python accepts an option cut short.
 */
const writing = (script: string, option: string) => `Bash(*${script}*${option}*)`;

export const DENY_RULES: { covers: Covers; rule: string }[] = [
  ...deny("framework", changing(".claude/**", ".agents/**", ".github/**", ".git/**", "tools/**", "templates/**", "tests/**", "node_modules/**")),
  ...deny("framework", changing("CLAUDE.md", "AGENTS.md", ".mcp.json", ".env", ".env.*", ".npmrc", "bunfig.toml", "package.json")),
  // No new scripts either: a posting could otherwise have Claude write one and then run it.
  ...deny("framework", changing("*.py", "*.ts", "*.js", "*.mjs", "*.sh", "*.ps1", "*.cmd", "*.bat")),
  ...deny("records", changing("job_search_tracker.csv", "documents/**", "cv/**", "cover_letters/**")),
  // The profile files are in .claude/ and CLAUDE.md, denied above.
  ...deny("delete", commands("rm", "*/rm", "rmdir", "unlink", "shred", "del", "erase", "rd", "mv", "truncate", "dd", "git")),
  ...deny("delete", ["Bash(find *-delete*)", "Bash(find *-exec*)"]),
  // Every script and program AI Job Search's settings have allowed that can write to a file it is given.
  ...deny("delete", [
    writing("fetch_page.py", "--o"), // --out
    writing("posting_guard.py", "--o"), // --out
    writing("html_report.py", "--o"), // --out
    writing("verify_pdf.py", "--d"), // --dump-text
    writing("rank_state.py", "--s"), // --state
    writing("job_key.py", "--m"), // --migrate, which rewrites the file --audit names
  ]),
  ...deny("delete", commands("pdftotext")), // its second argument, with no option to look for
  ...deny("submit", commands("curl", "wget", "ssh", "scp", "sftp", "nc", "ncat", "netcat", "telnet", "gh", "start", "open", "xdg-open", "explorer")),
  ...deny("email", commands("mail", "sendmail", "mutt", "msmtp")),
  ...deny("gmail", ["mcp__*"]),
  ...deny("shell", commands("bash", "sh", "zsh", "cmd", "cmd.exe", "powershell", "powershell.exe", "pwsh", "env", "xargs", "sudo")),
  ...deny("shell", ["Bash(eval *)"]),
  ...deny("shell", commands("py", "perl", "ruby", "python -c", "python3 -c", "python -", "python3 -", "node -e", "bun -e")),
];

/** The tools each run type has. A list of what exists, so a tool Claude Code adds later does not arrive by itself. */
const TOOLS: Record<RunType, string[]> = {
  rank: ["Agent", "Bash", "Edit", "Glob", "Grep", "Read", "Skill", "WebFetch", "WebSearch", "Write"],
};

/** Where a Rank run keeps its scores while it works. */
export const RANK_RESULTS = "job_scraper/rank-results.json";

/** What each run type may do unasked, beside what the project's own settings allow. */
const ALLOW: Record<RunType, string[]> = {
  rank: ["WebFetch", "WebSearch", ...changing(RANK_RESULTS)],
};

export function runTools(type: RunType): string {
  return TOOLS[type].join(",");
}

/** Claude Code's settings for a run of this type. */
export function runSettings(type: RunType) {
  return {
    permissions: {
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      deny: DENY_RULES.map(({ rule }) => rule),
      allow: ALLOW[type],
    },
  };
}
