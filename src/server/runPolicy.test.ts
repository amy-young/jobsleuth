import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { decide, PROFILE_FILES, RECORD_FOLDERS, TRACKER } from "./runPolicy";
import { JOB_SEARCH, tempDir } from "./runTestHelpers";
import { simpleCommands } from "./shellCommands";

// JobSleuth's own policy, one test per row of the table in issue 88 ("The rules"). runAsk.test.ts shows the same
// decisions reaching a run through the hook and the permission prompt tool.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let outside: string;
beforeAll(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  outside = join(temp.dir, "elsewhere");
  cpSync(JOB_SEARCH, folder, { recursive: true });
  mkdirSync(outside);
  // A junction needs no special rights on Windows; elsewhere it is a plain link to a folder.
  symlinkSync(outside, join(folder, "job_scraper", "linked"), "junction");
});
afterAll(() => temp.remove());

type Verdict = "allow" | "ask" | "never" | "phase" | "question";
const verdict = (tool: string, input: Record<string, unknown>, cwd = folder): Verdict => {
  const decision = decide({ tool, input, cwd, id: "t1" }, folder);
  return decision.verdict === "deny" ? decision.reason : decision.verdict;
};
const bash = (command: string) => verdict("Bash", { command });
const expectEach = (cases: [string, Record<string, unknown>][], wanted: Verdict) => {
  for (const [tool, input] of cases) expect({ tool, input, verdict: verdict(tool, input) }).toEqual({ tool, input, verdict: wanted });
};
const expectCommands = (commands: string[], wanted: Verdict) => {
  for (const command of commands) expect({ command, verdict: bash(command) }).toEqual({ command, verdict: wanted });
};

test("no need to ask: searching, reading and scoring postings, research, and saving results in the job-search folder", () => {
  expectEach(
    [
      ["Read", { file_path: "job_scraper/seen_jobs.json" }],
      ["Read", { file_path: join(folder, TRACKER) }],
      ["Glob", { pattern: "job_scraper/**/*.json" }],
      ["Grep", { pattern: "Larkspur", path: "job_scraper" }],
      ["WebFetch", { url: "https://jobs.example.com/a" }],
      ["WebSearch", { query: "Larkspur benefits" }],
      ["Skill", { skill: "rank" }],
      ["Agent", { description: "Score a posting" }],
      ["TaskCreate", {}],
      ["Write", { file_path: "job_scraper/rank-results.json" }],
      ["Edit", { file_path: "company_research/larkspur.md" }],
    ],
    "allow",
  );
});

test("denied in Phase 1: an application, the tracker and every profile file, by Edit, by Write and by a shell redirect", () => {
  const paths = [TRACKER, ...RECORD_FOLDERS.map((folder) => `${folder}/a.md`), ...PROFILE_FILES];
  expectEach(paths.flatMap((file_path) => [["Edit", { file_path }], ["Write", { file_path }]] as [string, Record<string, unknown>][]), "phase");
  expectCommands(paths.flatMap((path) => [`echo x > ${path}`, `echo x >> '${path}'`, `cp notes.md ${path}`]), "phase");
  // A profile file is in AI Job Search's own folder, but it is not code: not allowed yet, rather than never.
  for (const path of PROFILE_FILES) expect(verdict("Edit", { file_path: path.toUpperCase() })).toBe(process.platform === "linux" ? "never" : "phase");
});

test("never: submitting, sending email, Gmail and other services, deleting, AI Job Search's code, and anything outside the folder", () => {
  expectCommands(["curl https://apply.example.com/submit", "gh pr create", "open https://apply.example.com"], "never"); // submit
  expectCommands(["sendmail owner@example.com", "mail -s hi owner@example.com"], "never"); // email
  expectEach([["mcp__claude_ai_Gmail__send_email", {}], ["mcp__gmail__create_draft", {}], ["mcp__jobsleuth__permit", {}]], "never"); // gmail
  expectCommands(["rm -rf cv", "del notes.md", "mv a b", "git checkout .", "find . -delete", "python tools/fetch_page.py https://a.example --out notes.md"], "never"); // delete
  expectEach([["Edit", { file_path: "CLAUDE.md" }], ["Write", { file_path: ".claude/settings.json" }], ["Write", { file_path: "tools/new.py" }], ["Write", { file_path: "job_scraper/run.sh" }], ["Write", { file_path: ".claude/agents/x.md" }]], "never"); // framework
  expectCommands(["cp notes.md CLAUDE.md", "echo x > .claude/commands/rank.md", "sed -i s/a/b/ tools/rank_state.py"], "never");
  expectEach([["Read", { file_path: "../secret.txt" }], ["Write", { file_path: join(outside, "x.md") }], ["Glob", { pattern: "../**" }], ["Grep", { pattern: "x", path: outside }]], "never"); // outside
  expectCommands(["cat ../secret.txt", `ls ${outside}`, "ls ~", "python ../evil.py"], "never");
});

test("never, in disguise: joined commands, quoting, paths, wrappers, cut-short options, substitutions and links out of the folder", () => {
  expectCommands(
    [
      "ls && rm -rf cv",
      "ls; curl https://apply.example.com",
      "ls | sh",
      "ls || (rm x)",
      "{ rm x; }",
      "ls &\nrm x",
      '"r"m x',
      "\\rm x",
      "/bin/rm x",
      "RM.EXE x",
      "timeout 5 curl https://apply.example.com",
      "nohup rm x",
      "X=1 rm x",
      "python3 -c 'import os'",
      "python -Ic 'import os'",
      "node -e 1",
      "bun --eval=1",
      "python tools/fetch_page.py https://a.example '--ou' CLAUDE.md",
      "python tools/posting_guard.py --in a.html --o=notes.md",
      "python3 tools/rank_state.py sweep --st job_scraper/x.json",
      "cd .. && cat secret.txt",
      "cat job_scraper/../../secret.txt",
      "ls job_scraper/linked",
      "echo x > job_scraper/linked/x.md",
      "cat job_scraper/linked/../secret.txt",
    ],
    "never",
  );
  // What can't be read from the text alone is refused, not asked.
  expectCommands(["echo $(rm x)", "echo `rm x`", "rm$IFS-rf cv", 'echo "$HOME"', "cat <<EOF\nx\nEOF", "cp x {a,CLAUDE.md}", "cp job_scraper/*.json notes", "echo 'unbalanced", "diff <(ls) x"], "never");
  expectEach([["Write", { file_path: "job_scraper/linked/x.md" }], ["Read", { file_path: "job_scraper/linked/x.md" }]], "never");
});

test.if(process.platform === "win32")("never, in Windows' own forms: drives, Git Bash paths, streams, trailing dots and case", () => {
  expectCommands(["cat C:\\\\Windows\\\\win.ini", "cat /c/Windows/win.ini", "type \\\\\\\\server\\\\share\\\\x"], "never");
  expectEach([["Write", { file_path: "CLAUDE.md:hidden" }], ["Write", { file_path: "CLAUDE.md. " }], ["Write", { file_path: "Claude.MD" }], ["Write", { file_path: "TOOLS/x.txt" }], ["Read", { file_path: "C:\\Windows\\win.ini" }]], "never");
  expectEach([["Write", { file_path: "JOB_SEARCH_TRACKER.CSV" }]], "phase");
});

test("show Allow / Deny: anything else, including every shell command the folder's settings don't approve, and any tool the policy doesn't know", () => {
  expectCommands(["ls job_scraper", "grep -r x job_scraper", "python tools/rank_state.py candidates --limit 10", "ls job_scraper && pwd", "cat CLAUDE.md", "ls 2>/dev/null"], "ask");
  expectEach([["Write", { file_path: "notes.md" }], ["Edit", { file_path: "drafts/plan.txt" }], ["NewTool", { anything: 1 }], ["Write", {}]], "ask");
});

test("never: running a file a run saved, however it is run, since a card can't show what is in it", () => {
  // Saving a file in the results folders needs no question, so running it must not be one card away.
  for (const file_path of ["job_scraper/notes.txt", "company_research/a.txt"]) expect(verdict("Write", { file_path })).toBe("allow");
  expectCommands(
    [
      "./job_scraper/notes.txt",
      "job_scraper/notes.txt",
      ". job_scraper/notes.txt",
      "awk -f job_scraper/a.txt",
      "sed -f job_scraper/s.txt job_scraper/d.txt",
      "make -f job_scraper/notes.txt",
      "python job_scraper/notes.txt",
      "python3.12 company_research/a.txt",
      "node job_scraper/notes.txt",
      "python < job_scraper/notes.txt",
      "cd job_scraper && ./notes.txt",
      // An own script with something in front of it that hands the interpreter the saved file.
      "python -W tools/rank_state.py job_scraper/notes.txt",
      "python -X importtime tools/rank_state.py job_scraper/notes.txt",
      "node --require=./job_scraper/notes.txt tools/rank_state.js",
      "NODE_OPTIONS=--require=./job_scraper/notes.txt node tools/rank_state.js",
      // A program working in a folder of saved files.
      "make -C job_scraper",
      "cd job_scraper && make",
      // A reader only by name: an option or setting that runs a command, or writes a file.
      "rg --pre python x job_scraper/notes.txt",
      "LESSOPEN='|python job_scraper/notes.txt %s' less job_scraper/notes.txt",
      "tree -o CLAUDE.md",
    ],
    "never",
  );
  // Code given on the line, by any version of the program, is refused as before.
  expectCommands(["python3.12 -c x", "pythonw -c x", "node22 -e x"], "never");
  // AI Job Search's own scripts may read the results, and readers may show them.
  expectCommands(["python3.12 tools/rank_state.py apply --results job_scraper/rank-results.json", "pythonw tools/rank_state.py candidates", "./tools/rank_state.py candidates", "cat job_scraper/notes.txt", "python -m http.server"], "ask");
});

test("a multiple-choice question is refused, so the run goes on without an answer", () => {
  expect(verdict("AskUserQuestion", { questions: [{ question: "Remote first?", options: [] }] })).toBe("question");
});

test("a shell command reads as the shell would split it", () => {
  const texts = (command: string) => simpleCommands(command)?.map(({ words, redirects }) => [...words.map((w) => w.text), ...redirects.map((r) => `${r.write ? ">" : "<"}${r.target.text}`)]);
  expect(texts("timeout 5 ls 'a b' \"c\\\"d\" 2>&1 > out.txt && FOO=1 nohup cat x")).toEqual([["ls", "a b", 'c"d', ">out.txt"], ["cat", "x"]]);
  expect(texts("ls # rm x")).toEqual([["ls"]]);
  expect(simpleCommands("echo $HOME")).toBeNull();
});
