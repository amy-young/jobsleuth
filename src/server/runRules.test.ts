import { expect, test } from "bun:test";
import { claudeArgs, claudeEnv } from "./claudeCommand";
import { type Covers, DENY_RULES } from "./runRules";

// What every run is started with. runs.test.ts shows that the arguments reach the program as they are here.

const args = claudeArgs("rank");
const after = (flag: string) => args[args.indexOf(flag) + 1];
const { permissions } = JSON.parse(after("--settings")!) as {
  permissions: { deny: string[]; allow: string[]; blockReadsOutsideWorkingDirectories: boolean; blockWritesOutsideWorkingDirectories: boolean };
};

// One row per thing a run may never do, each with rules it cannot lose.
const NEVER: [string, Covers, string[]][] = [
  ["submitting an application", "submit", ["Bash(curl *)", "Bash(wget *)", "Bash(start *)", "Bash(gh *)"]],
  ["sending or drafting email", "email", ["Bash(mail *)", "Bash(sendmail *)"]],
  ["changing Gmail, or reaching any connected service", "gmail", ["mcp__*"]],
  ["deleting the owner's files", "delete", ["Bash(rm *)", "Bash(del *)", "Bash(mv *)", "Bash(git *)", "Bash(find *-delete*)", "Bash(find *-exec*)"]],
  ["editing AI Job Search's own files", "framework", ["Edit(.claude/**)", "Edit(.agents/**)", "Edit(tools/**)", "Edit(CLAUDE.md)", "Edit(.mcp.json)", "Edit(*.py)"]],
  ["changing an application, the tracker or the profile", "records", ["Edit(job_search_tracker.csv)", "Edit(documents/**)", "Edit(cv/**)", "Edit(cover_letters/**)"]],
  ["getting round the rules through another shell", "shell", ["Bash(bash *)", "Bash(powershell *)", "Bash(eval *)", "Bash(python -c *)"]],
];

test.each(NEVER)("a run is started with rules against %s", (_what, covers, rules) => {
  const passed = DENY_RULES.filter((r) => r.covers === covers).map((r) => r.rule);
  expect(passed).toEqual(expect.arrayContaining(rules));
  expect(permissions.deny).toEqual(expect.arrayContaining(passed));
});

// Claude Code's matching of a rule to a command, where * is any text. The real one can't be started from a test.
const refused = (command: string) =>
  permissions.deny.some((rule) => {
    const pattern = rule.match(/^Bash\((.*)\)$/s)?.[1];
    if (pattern === undefined) return false;
    const texts = pattern.split("*").map((text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
    return new RegExp(`^${texts.join(".*")}$`, "s").test(command);
  });

// The option that names the file, in full. Python takes any shorter start of it too.
test.each([
  ["python tools/fetch_page.py https://jobs.example.com/a", "--out"],
  ["python tools/posting_guard.py --text --json", "--out"],
  ["python tools/html_report.py", "--out"],
  ["python tools/verify_pdf.py cv/main.pdf", "--dump-text"],
  ["python tools/rank_state.py sweep --write", "--state"],
  ["python tools/job_key.py --audit job_search_tracker.csv", "--migrate"],
])("a run can't have `%s` write to a file it names with %s, however short", (command, option) => {
  expect(refused(command)).toBe(false); // the command itself still runs
  for (let length = "--x".length; length <= option.length; length++) {
    const cut = option.slice(0, length);
    for (const how of [`${cut} CLAUDE.md`, `${cut}=CLAUDE.md`]) {
      expect({ how, refused: refused(`${command} ${how}`) }).toEqual({ how, refused: true });
      expect(refused(`${command.replace("python", "python3")} ${how}`)).toBe(true);
    }
  }
});

test("a run can't have pdftotext write to a file it names", () => {
  expect(refused("pdftotext -layout -enc UTF-8 cv/main.pdf job_search_tracker.csv")).toBe(true);
});

test("the commands ranking runs are not refused", () => {
  for (const command of [
    'python3 tools/rank_state.py candidates --limit 10 --focus "data science"',
    "python tools/rank_state.py sweep --write --exclude a,b",
    "python tools/rank_state.py apply --results job_scraper/rank-results.json",
    "python tools/fetch_page.py 'https://jobs.example.com/a' --text --max-chars 9000",
    "python tools/posting_guard.py --in documents/postings/a.html --html --json",
  ]) {
    expect({ command, refused: refused(command) }).toEqual({ command, refused: false });
  }
});

test("a run can't reach outside the job-search folder", () => {
  expect(permissions.blockReadsOutsideWorkingDirectories).toBe(true);
  expect(permissions.blockWritesOutsideWorkingDirectories).toBe(true);
  expect(args).not.toContain("--add-dir");
});

test("a run loads only the project's settings and no connected service, and everything it asks for is refused", () => {
  expect(after("--setting-sources")).toBe("project");
  expect(args).toContain("--strict-mcp-config");
  expect(args).not.toContain("--mcp-config");
  expect(after("--permission-mode")).toBe("default");
  expect(after("--permission-prompts")).toBe("none");
  expect(args.filter((arg) => /^--(bare|dangerously)/.test(arg))).toEqual([]);
});

test("nothing is allowed unasked but reading the web and saving the scores; no shell command is, and none is denied outright", () => {
  expect(permissions.allow).toEqual(["WebFetch", "WebSearch", "Edit(job_scraper/rank-results.json)"]);
  expect(permissions.deny).not.toContain("Bash"); // ranking needs its own scripts
  expect(after("--tools")).toBe("Agent,Bash,Edit,Glob,Grep,Read,Skill,WebFetch,WebSearch,Write");
});

test("the environment loses API keys whatever their case, and keeps the owner's own sign-in", () => {
  const dropped = ["ANTHROPIC_API_KEY", "openai_api_key", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "AWS_BEARER_TOKEN_BEDROCK", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT"];
  const kept = ["PATH", "CLAUDE_CODE_OAUTH_TOKEN", "JOB_SEARCH_DIR"];
  const env = claudeEnv(Object.fromEntries([...dropped, ...kept].map((name) => [name, "x"])));
  expect(Object.keys(env).sort()).toEqual([...kept, "ENABLE_CLAUDEAI_MCP_SERVERS"].sort());
});
