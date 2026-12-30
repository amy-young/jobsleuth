import { afterAll, beforeAll, expect, test } from "bun:test";
import { cpSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { OFFERED_WHYS } from "../shared/hidden";
import { type HeldEdit, type ProfileChange, SUGGESTION_OUTCOMES } from "../shared/run";
import { parseJobTypes } from "./jobTypes";
import {
  type Approval,
  BEHAVIORAL_PROFILE,
  CANDIDATE_PROFILE,
  decide,
  draftFilesIn,
  findPlace,
  findSection,
  CLAUDE_MD,
  FETCH_POSTING,
  JOB_EVALUATION,
  MAX_SUGGESTIONS,
  placeEdits,
  placesFor,
  type PolicyRun,
  PROFILE_FILES,
  READ_ANY_POSTING,
  READ_PASTED,
  READ_POSTING,
  READERS,
  RECORD_FOLDERS,
  RULE_PLACES,
  SEARCH_QUERIES,
  sectionsOf,
  TRACKER,
  WRITING_STYLE,
} from "./runPolicy";
import { JOB_SEARCH, placePayFiles, REPO, tempDir } from "./runTestHelpers";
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

const RANK: PolicyRun = { type: "rank", drafting: null, suggestions: [] };
type Verdict = "allow" | "ask" | "never" | "unlisted" | "phase" | "propose";
const verdict = (tool: string, input: Record<string, unknown>, cwd = folder, run: PolicyRun = RANK): Verdict => {
  const decision = decide({ tool, input, cwd, id: "t1" }, folder, run);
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
  expectCommands(paths.flatMap((path) => [`echo x > ${path}`, `echo x >> '${path}'`]), "phase");
  // A profile file is in AI Job Search's own folder, but it is not code: not allowed yet, rather than never.
  // In upper case they are the same files where case doesn't count, and other files where it does.
  for (const path of PROFILE_FILES) expect(verdict("Edit", { file_path: path.toUpperCase() })).toBe(process.platform === "linux" ? "ask" : "phase");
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
  // A file glued to a short option is read as much as one after it.
  const away = `${outside.replaceAll("\\", "/")}/secret.txt`;
  expectCommands([`grep -f${away} job_scraper/seen_jobs.json`, `date -f${away}`, `du -X${away} .`, `jq -L${outside.replaceAll("\\", "/")} . job_scraper/seen_jobs.json`, "grep -f../secret.txt x"], "never");
  // Glued to a short option, a path with `=` in it is the whole of what follows the letter, not just what follows `=`.
  const equalsFolder = join(folder, "job_scraper", "x=y");
  mkdirSync(equalsFolder, { recursive: true });
  const climb = "../x=y/../../../elsewhere/secret.txt";
  for (const command of [`date -f${climb}`, `grep -f${climb} ../seen_jobs.json`]) {
    expect({ command, verdict: verdict("Bash", { command }, equalsFolder) }).toEqual({ command, verdict: "never" });
  }
  // Behind a run of short options, the path starts wherever the program decides.
  const inJobScraper = (command: string) => verdict("Bash", { command }, join(folder, "job_scraper"));
  expect(inJobScraper("grep -if../../elsewhere/secret.txt seen_jobs.json")).toBe("never");
  expectCommands([`date -uf${away}`, `du -sX${away} .`], "never");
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
      "node -e 1",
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
  // Options spelled in a way the never lists don't name: refused as a program off the list, the panel showing them whole.
  expectCommands(["python -Ic 'import os'", "bun --eval=1", "cp job_scraper/*.json notes"], "unlisted");
  expectCommands(["echo $(rm x)", "echo `rm x`", "rm$IFS-rf cv", 'echo "$HOME"', "cat <<EOF\nx\nEOF", "cp x {a,CLAUDE.md}", "echo 'unbalanced", "diff <(ls) x"], "never");
  expectEach([["Write", { file_path: "job_scraper/linked/x.md" }], ["Read", { file_path: "job_scraper/linked/x.md" }]], "never");
});

test.if(process.platform === "win32")("never, in Windows' own forms: drives, Git Bash paths, streams, trailing dots and case", () => {
  expectCommands(["cat C:\\\\Windows\\\\win.ini", "cat /c/Windows/win.ini", "cat \\\\\\\\server\\\\share\\\\x"], "never");
  expectEach([["Write", { file_path: "CLAUDE.md:hidden" }], ["Write", { file_path: "CLAUDE.md. " }], ["Write", { file_path: "Claude.MD" }], ["Write", { file_path: "TOOLS/x.txt" }], ["Read", { file_path: "C:\\Windows\\win.ini" }]], "never");
  expectEach([["Write", { file_path: "JOB_SEARCH_TRACKER.CSV" }]], "phase");
  // A program off the list reading a full path outside, by its Git Bash path, is never too: the path is there.
  const gitBash = outside.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
  expectCommands([`sed -n 1p ${gitBash}`], "never");
});

test("show Allow / Deny: a tool, file or address the policy doesn't know", () => {
  expectEach([["Write", { file_path: "notes.md" }], ["Edit", { file_path: "drafts/plan.txt" }], ["NewTool", { anything: 1 }], ["Write", {}]], "ask");
});

/** The folder with forward slashes, as Claude writes a full path in a shell command. */
const full = () => folder.replaceAll("\\", "/");

test("show Allow / Deny: a command of listed programs, and of AI Job Search's own scripts run plainly", () => {
  const FILE = "job_scraper/seen_jobs.json";
  const forms: Record<string, string> = { jq: `jq . ${FILE}`, cut: `cut -c1 ${FILE}`, grep: `grep x ${FILE}`, diff: `diff ${FILE} ${FILE}`, which: "which cat", date: "date", pwd: "pwd", true: "true", false: "false", echo: "echo hi" };
  // One row per program on the list.
  expectCommands([...READERS].map((reader) => forms[reader] ?? `${reader} ${FILE}`), "ask");
  expectCommands(["cd job_scraper && cat seen_jobs.json", "ls 2>/dev/null", "ls job_scraper && pwd", "grep -r x job_scraper", "cat CLAUDE.md"], "ask");
  // A word longer than a file name can be is just text, not a file outside the folder.
  expectCommands([`grep '${"data science ".repeat(40)}' job_scraper/seen_jobs.json`], "ask");
  expectCommands(
    [
      "python tools/rank_state.py candidates --limit 10",
      "python3.12 tools/rank_state.py apply --results job_scraper/rank-results.json",
      "pythonw tools/rank_state.py candidates",
      "./tools/rank_state.py candidates",
      "node tools/x.js",
      "bun tools/x.ts",
      "bun run .agents/skills/freehire-search/cli/src/cli.ts detail https://jobs.example.com/a --format plain",
      `bun run ${full()}/.agents/skills/freehire-search/cli/src/cli.ts detail https://jobs.example.com/a --format plain`,
      `python ${full()}/tools/posting_guard.py --text --json`,
    ],
    "ask",
  );
});

test.if(process.platform === "win32")("an own script by its Git Bash path is the same file", () => {
  const gitBash = full().replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);
  expectCommands([`python ${gitBash}/tools/posting_guard.py --text --json`], "ask");
  expectCommands([`bun run ${gitBash}/.agents/skills/linkedin-search/cli/src/cli.ts detail 'https://jobs.example.com/a' --format plain | python ${gitBash}/tools/posting_guard.py --text --json`], "allow");
});

const DETAIL = "detail 'https://jobs.example.com/a' --format plain";
const cliOf = (portal: string) => `.agents/skills/${portal}/cli/src/cli.ts`;
const GUARD = "python tools/posting_guard.py --text --json";

test("no need to ask: a portal CLI's detail piped into posting_guard.py, short or full path", () => {
  expectCommands(
    [
      `bun run ${cliOf("freehire-search")} ${DETAIL} | ${GUARD}`,
      `bun run ${full()}/${cliOf("linkedin-search")} ${DETAIL} | python ${full()}/tools/posting_guard.py --text --json`,
      `bun run ${cliOf("linkedin-search")} ${DETAIL} | python3 tools/posting_guard.py --text --json`,
      `bun run ${cliOf("linkedin-search")} ${DETAIL} | python3.12 tools/posting_guard.py --json --text`,
      `bun run ${cliOf("linkedin-search")} detail https://jobs.example.com/a | python tools/posting_guard.py --text`,
      `bun run ${cliOf("linkedin-search")} detail https://jobs.example.com/a --format=plain | ${GUARD}`,
      `bun ${cliOf("freehire-search")} ${DETAIL} | ${GUARD}`,
      `bun run ${cliOf("freehire-search")} ${DETAIL} |\n  ${GUARD}`,
    ],
    "allow",
  );
});

test("the posting read Rank's advice names is allowed as it is filled in, and saving a posting to a file first is never allowed", () => {
  expect(bash(READ_POSTING.replace("<portal>", "linkedin-search").replace("<url>", "'https://jobs.example.com/a'"))).toBe("allow");
  expect(bash(`bun run ${cliOf("freehire-search")} detail 'https://jobs.example.com/a' --format plain > job_scraper/tmp_rank_a1.txt`)).toBe("never");
});

test("show Allow / Deny, as before: anything else piped into or out of the posting guard", () => {
  const cli = `bun run ${cliOf("freehire-search")}`;
  expectCommands(
    [
      `cat job_scraper/seen_jobs.json | ${GUARD}`,
      `python tools/rank_state.py ${DETAIL} | ${GUARD}`,
      `${cli} ${DETAIL} | ${GUARD} | cat`,
      `${cli} ${DETAIL} && ${GUARD}`,
      `${cli} ${DETAIL}; ${GUARD}`,
      `${cli} ${DETAIL} || ${GUARD}`,
      `${cli} ${DETAIL} |& ${GUARD}`,
      `${cli} ${DETAIL}\n| ${GUARD}`,
      `${cli} ${DETAIL} 2>/dev/null | ${GUARD}`,
      `${cli} ${DETAIL} >&2 | ${GUARD}`,
      `${cli} ${DETAIL} 2>&1 | ${GUARD}`,
      `${cli} ${DETAIL} | ${GUARD} 1>&2`,
      `${cli} ${DETAIL} | ${GUARD} < job_scraper/seen_jobs.json`,
      `${cli} ${DETAIL} | ${GUARD} > notes.md`,
      `${cli} ${DETAIL} | python tools/posting_guard.py --json`,
      `${cli} ${DETAIL} | python tools/posting_guard.py --text --html`,
      `${cli} ${DETAIL} | python tools/posting_guard.py --text --in job_scraper/a.html`,
      `${cli} ${DETAIL} | python tools/posting_guard.py --text --text`,
      `${cli} ${DETAIL} | python tools/rank_state.py --text`,
      `${cli} search https://jobs.example.com/a --format plain | ${GUARD}`,
      `${cli} list | ${GUARD}`,
      `${cli} detail --format plain | ${GUARD}`,
      `${cli} detail jobs.example.com/a | ${GUARD}`,
      `${cli} detail https://jobs.example.com/a https://jobs.example.com/b | ${GUARD}`,
      `${cli} detail https://jobs.example.com/a --format json | ${GUARD}`,
      `${cli} ${DETAIL} | ./tools/posting_guard.py --text --json`,
      `cd job_scraper && ${cli.replace(".agents", "../.agents")} ${DETAIL} | python ../tools/posting_guard.py --text --json`,
    ],
    "ask",
  );
});

const LINK = "'https://jobs.example.com/a'";
const READER = `python tools/read_posting.py ${LINK}`;
const HTML_GUARD = "python tools/posting_guard.py --html --json";

test("no need to ask: AI Job Search's posting reader for one link, piped into posting_guard.py --html, short or full path", () => {
  expect(bash(READ_ANY_POSTING.replace("<url>", LINK))).toBe("allow");
  expectCommands(
    [
      `python3 tools/read_posting.py ${LINK} | python3 tools/posting_guard.py --html --json`,
      `python3.12 tools/read_posting.py ${LINK} | python3.12 tools/posting_guard.py --json --html`,
      `${READER} | python tools/posting_guard.py --html`,
      `python ${full()}/tools/read_posting.py ${LINK} | python ${full()}/tools/posting_guard.py --html --json`,
      `python tools/read_posting.py http://jobs.example.com/a | ${HTML_GUARD}`,
      `${READER} |\n  ${HTML_GUARD}`,
    ],
    "allow",
  );
});

test("an allowed posting read or WebFetch names the link it reads, for the check that it is no link to this computer; nothing else names one", () => {
  const readsBy = (tool: string, input: Record<string, unknown>) => {
    const decision = decide({ tool, input, cwd: folder, id: "t1" }, folder, RANK);
    return decision.verdict === "allow" ? (decision.reads ?? null) : decision.verdict;
  };
  const reads = (command: string) => readsBy("Bash", { command });
  expect(reads(READ_ANY_POSTING.replace("<url>", "'http://127.0.0.1:8080/'"))).toBe("http://127.0.0.1:8080/");
  expect(reads(`python ${full()}/tools/read_posting.py ${LINK} | python tools/posting_guard.py --html`)).toBe("https://jobs.example.com/a");
  expect(reads(FETCH_POSTING.replace("<url>", "'http://127.0.0.1:8080/'"))).toBe("http://127.0.0.1:8080/");
  expect(reads(`python ${full()}/tools/fetch_page.py ${LINK} --text | python tools/posting_guard.py --text`)).toBe("https://jobs.example.com/a");
  expect(reads(READ_POSTING.replace("<portal>", "linkedin-search").replace("<url>", "http://localhost/a"))).toBe("http://localhost/a");
  expect(reads(`bun run ${cliOf("freehire-search")} detail https://jobs.example.com/b --format=plain | ${GUARD}`)).toBe("https://jobs.example.com/b");
  expect(readsBy("WebFetch", { url: "http://127.0.0.1:8080/", prompt: "Summarise" })).toBe("http://127.0.0.1:8080/");
  expect(readsBy("WebFetch", { url: "https://jobs.example.com/a", prompt: "Summarise" })).toBe("https://jobs.example.com/a");
  const others: [string, Record<string, unknown>][] = [
    ["WebFetch", { prompt: "Summarise" }],
    ["WebSearch", { query: "localhost" }],
    ["Bash", { command: `python tools/posting_guard.py --text --json <<'POSTING'
http://localhost/
POSTING` }],
    ["Read", { file_path: "job_scraper/seen_jobs.json" }],
    ["Grep", { pattern: "localhost", path: "job_scraper" }],
  ];
  for (const [tool, input] of others) expect({ tool, reads: readsBy(tool, input) }).toEqual({ tool, reads: null });
});

test("never: the posting reader in any other form, so no posting is read without the posting check", () => {
  expectCommands(
    [
      READER,
      `${READER} > notes.md`,
      `${READER} > job_scraper/tmp.txt`,
      `${READER} | ${HTML_GUARD} > notes.md`,
      `${READER} | ${HTML_GUARD} < job_scraper/seen_jobs.json`,
      `${READER} 2>&1 | ${HTML_GUARD}`,
      `${READER} 2>/dev/null | ${HTML_GUARD}`,
      `${READER} >&2 | ${HTML_GUARD}`,
      // The guard missing, swapped or in the wrong mode.
      `${READER} | cat`,
      `${READER} | python tools/rank_state.py --html --json`,
      `${READER} | ./tools/posting_guard.py --html --json`,
      `${READER} | python tools/posting_guard.py --text --json`,
      `${READER} | python tools/posting_guard.py --text --html`,
      `${READER} | python tools/posting_guard.py --html --html`,
      `${READER} | python tools/posting_guard.py --json`,
      // Extra arguments, or no link.
      `${READER} 'https://jobs.example.com/b' | ${HTML_GUARD}`,
      `${READER} --timeout 5 | ${HTML_GUARD}`,
      `python tools/read_posting.py | ${HTML_GUARD}`,
      // Not a web link.
      `python tools/read_posting.py jobs.example.com/a | ${HTML_GUARD}`,
      `python tools/read_posting.py file:///etc/passwd | ${HTML_GUARD}`,
      `python tools/read_posting.py 'javascript:alert(1)' | ${HTML_GUARD}`,
      `python tools/read_posting.py ftp://jobs.example.com/a | ${HTML_GUARD}`,
      // Chained.
      `${READER} && ${HTML_GUARD}`,
      `${READER}; ${HTML_GUARD}`,
      `${READER} || ${HTML_GUARD}`,
      `${READER} |& ${HTML_GUARD}`,
      `${READER}\n| ${HTML_GUARD}`,
      `${READER} | ${HTML_GUARD} | cat`,
      `pwd && ${READER} | ${HTML_GUARD}`,
      `cd job_scraper && python ../tools/read_posting.py ${LINK} | python ../tools/posting_guard.py --html --json`,
      // Another interpreter or form.
      `node tools/read_posting.py ${LINK} | ${HTML_GUARD}`,
      `bun tools/read_posting.py ${LINK} | ${HTML_GUARD}`,
      `./tools/read_posting.py ${LINK} | ${HTML_GUARD}`,
    ],
    "never",
  );
  const refusal = decide({ tool: "Bash", input: { command: READER }, cwd: folder, id: "t1" }, folder, RANK);
  expect(refusal.verdict === "deny" && refusal.message).toContain(READ_ANY_POSTING);
});

const FETCHER = `python tools/fetch_page.py ${LINK} --text`;
const TEXT_GUARD = "python tools/posting_guard.py --text --json";

test("no need to ask: AI Job Search's page fetcher for one link with --text, piped into posting_guard.py --text, short or full path", () => {
  expect(bash(FETCH_POSTING.replace("<url>", LINK))).toBe("allow");
  expectCommands(
    [
      `python3 tools/fetch_page.py ${LINK} --text | python3 tools/posting_guard.py --text --json`,
      `python3.12 tools/fetch_page.py ${LINK} --text | python3.12 tools/posting_guard.py --json --text`,
      `${FETCHER} | python tools/posting_guard.py --text`,
      `python ${full()}/tools/fetch_page.py ${LINK} --text | python ${full()}/tools/posting_guard.py --text --json`,
      `python tools/fetch_page.py http://jobs.example.com/a --text | ${TEXT_GUARD}`,
    ],
    "allow",
  );
});

test("never: the page fetcher in any other form, so no page is fetched without the posting check", () => {
  expectCommands(
    [
      `python tools/fetch_page.py ${LINK}`,
      FETCHER,
      `${FETCHER} --max-chars 9000 | ${TEXT_GUARD}`,
      `python tools/fetch_page.py ${LINK} | ${TEXT_GUARD}`,
      `python tools/fetch_page.py ${LINK} | ${HTML_GUARD}`,
      `${FETCHER} | ${HTML_GUARD}`,
      `${FETCHER} | python tools/posting_guard.py --in a.html --text --json`,
      `${FETCHER} 2>&1 | ${TEXT_GUARD}`,
      `${FETCHER} > notes.md`,
      // Chained.
      `${FETCHER} | cat`,
      `${FETCHER} && ${TEXT_GUARD}`,
      `${FETCHER}; ${TEXT_GUARD}`,
      `${FETCHER} || ${TEXT_GUARD}`,
      `${FETCHER} |& ${TEXT_GUARD}`,
      `${FETCHER}
| ${TEXT_GUARD}`,
      `pwd && ${FETCHER} | ${TEXT_GUARD}`,
      `cd job_scraper && python ../tools/fetch_page.py ${LINK} --text | python ../tools/posting_guard.py --text --json`,
      // Another interpreter or form.
      `node tools/fetch_page.py ${LINK} --text | ${TEXT_GUARD}`,
      `bun tools/fetch_page.py ${LINK} --text | ${TEXT_GUARD}`,
      `./tools/fetch_page.py ${LINK} --text | ${TEXT_GUARD}`,
      // Not a web link, or two.
      `python tools/fetch_page.py jobs.example.com/a --text | ${TEXT_GUARD}`,
      `python tools/fetch_page.py file:///etc/passwd --text | ${TEXT_GUARD}`,
      `python tools/fetch_page.py ftp://jobs.example.com/a --text | ${TEXT_GUARD}`,
      `python tools/fetch_page.py ${LINK} 'https://jobs.example.com/b' --text | ${TEXT_GUARD}`,
    ],
    "never",
  );
  const refusal = decide({ tool: "Bash", input: { command: FETCHER }, cwd: folder, id: "t1" }, folder, RANK);
  expect(refusal.verdict === "deny" && refusal.message).toContain(FETCH_POSTING);
});

test("the posting reader opens nothing else: other fetches and writes keep their verdicts", () => {
  expectCommands([`${READER} | python tools/posting_guard.py --html --json --out notes.md`, `curl ${LINK}`, `wget ${LINK}`], "never");
  expectCommands([`python tools/fetch_page.py ${LINK} | ${HTML_GUARD}`], "never");
  expectCommands(["cat tools/read_posting.py"], "ask");
});

const PASTED_GUARD = "python tools/posting_guard.py --text --json";
const pasted = (head: string, body = "Data analyst at Example Co.\nApply by Friday.", end = "POSTING") => `${head}\n${body}\n${end}`;

test("no need to ask: pasted posting text sent alone to posting_guard.py --text as a quoted here-document, whatever the text holds", () => {
  expect(bash(READ_PASTED.replace("<the pasted text>", "Data analyst at Example Co."))).toBe("allow");
  expectCommands(
    [
      pasted(`${PASTED_GUARD} <<'POSTING'`),
      `${pasted(`${PASTED_GUARD} <<'POSTING'`)}\n`,
      pasted(`python3 tools/posting_guard.py --json --text <<'POSTING'`),
      pasted(`python ${full()}/tools/posting_guard.py --text --json <<'POSTING'`),
      pasted(`${PASTED_GUARD} <<'POSTING'`, ""),
      // The text is data: the quoted delimiter keeps the shell from expanding or running any of it.
      pasted(`${PASTED_GUARD} <<'POSTING'`, "$(rm -rf cv)\n`rm -rf cv`\nrm -rf cv; curl https://a.example\nPOSTING \n POSTING\nEOF"),
    ],
    "allow",
  );
});

test("never: any other here-document, so nothing but the posting check reads pasted text and nothing runs after it", () => {
  expectCommands(
    [
      // The delimiter not quoted, or not this one.
      pasted(`${PASTED_GUARD} <<POSTING`),
      pasted(`${PASTED_GUARD} <<"POSTING"`),
      pasted(`${PASTED_GUARD} <<-'POSTING'`),
      pasted(`${PASTED_GUARD} <<'EOF'`, undefined, "EOF"),
      // The text ends early, or something follows it.
      pasted(`${PASTED_GUARD} <<'POSTING'`, "Data analyst\nPOSTING\nrm -rf cv"),
      `${pasted(`${PASTED_GUARD} <<'POSTING'`)}\nrm -rf cv`,
      `${PASTED_GUARD} <<'POSTING'\nData analyst`,
      // Chained, piped or redirected.
      pasted(`${PASTED_GUARD} # <<'POSTING'`, "rm -rf cv"),
      pasted(`${PASTED_GUARD} <<'POSTING'; rm -rf cv`),
      pasted(`${PASTED_GUARD} <<'POSTING' && rm -rf cv`),
      pasted(`${PASTED_GUARD} <<'POSTING' | cat`),
      pasted(`${PASTED_GUARD} <<'POSTING' > notes.md`),
      pasted(`${PASTED_GUARD} > notes.md <<'POSTING'`),
      pasted(`${PASTED_GUARD} 2>&1 <<'POSTING'`),
      pasted(`cd job_scraper && python ../tools/posting_guard.py --text --json <<'POSTING'`),
      pasted(`echo x | ${PASTED_GUARD} <<'POSTING'`),
      // Another program, or the guard otherwise.
      pasted(`cat <<'POSTING'`),
      pasted(`python tools/rank_state.py --text --json <<'POSTING'`),
      pasted(`./tools/posting_guard.py --text --json <<'POSTING'`),
      pasted(`python tools/posting_guard.py --html --json <<'POSTING'`),
      pasted(`${PASTED_GUARD} --out notes.md <<'POSTING'`),
      pasted(`${PASTED_GUARD} notes.md <<'POSTING'`),
    ],
    "never",
  );
  const refusal = decide({ tool: "Bash", input: { command: pasted(`${PASTED_GUARD} <<POSTING`) }, cwd: folder, id: "t1" }, folder, RANK);
  expect(refusal.verdict === "deny" && refusal.message).toContain(READ_PASTED);
});

test("unlisted: a program off the list, however it is approved or dressed, refused and shown as not on JobSleuth's list", () => {
  const cli = ".agents/skills/x/cli/src/cli.ts";
  // Plain reads with a program JobSleuth doesn't list are refused all the same, but as a gap in its list, not the never row.
  expectCommands(["sed -n 1,5p notes.txt", "find . -name '*.md'", "awk 1 README.md", "sort README.md", "mkdir job_scraper/x"], "unlisted");
  // So are reads of AI Job Search's files and the Phase 1 records, and patterns that only look like full paths.
  expectCommands(["sed -n 1p CLAUDE.md", "find tools -name x", "find . -name '*.py'", "sort job_search_tracker.csv", "sed -n '/a/,/b/p' cv/x.md", "awk '/x/' notes.txt"], "unlisted");
  expectCommands(
    [
      // Programs that run code hidden in their arguments.
      "test -v 'a[$(rm -rf company_research)]'",
      "printf -v 'a[$(rm -rf company_research)]' x",
      "let 'a[$(rm -rf company_research)]'",
      "declare -i x='a[$(rm -rf company_research)]'",
      "mapfile -C 'rm -rf company_research' -c 1 < README.md",
      "trap 'rm -rf company_research' EXIT",
      `awk 'BEGIN{system("rm -rf company_research")}'`,
      "sed -n '1e rm -rf company_research' README.md",
      "tar -xf a.tar --to-command='rm -rf company_research'",
      // Programs simply not on the list.
      "pip install x",
      "make",
      "python",
      "python -m http.server",
      // Listed programs and own scripts with something in front, or run by another program.
      "X=1 cat README.md",
      "nohup cat README.md",
      "timeout 5 cat README.md",
      "command cat README.md",
      "X=1 python tools/rank_state.py",
      "bun run .agents/skills/x/other.ts",
      "bun run .agents/skills/x/cli/src/other.ts",
      `bun --preload=./job_scraper/notes.txt run ${cli}`,
      `bun run --hot ${cli}`,
      "bun run job_scraper/notes.txt",
      "deno tools/x.ts",
    ],
    "unlisted",
  );
  expectCommands(
    [
      // What the shell reader can't read, and listed programs by another path.
      "[[ 1 -eq 'a[$(python job_scraper/notes.txt)]' ]]",
      "[[ -f job_scraper/seen_jobs.json ]] && [[ 1 -eq 'a[$(rm -rf ~)]' ]]",
      "LD_PRELOAD=job_scraper/notes.txt cat README.md",
      "(( 'a[1]' ))",
      "/usr/bin/cat README.md",
      "~/bin/cat README.md",
      `${outside.replaceAll("\\", "/")}/cat README.md`,
      "ls & rm x",
      "f() { rm x; }",
      // Keywords, which the shell reader takes as words, in front of a never-row program.
      "if true; then rm x; fi",
      "! rm x",
      // A program off the list that writes a file Edit or Write may not change.
      "sed -i s/a/b/ tools/rank_state.py",
      "sort -o CLAUDE.md x",
    ],
    "never",
  );
});

test("a never or phase refusal in any part of a joined command outranks an unlisted program in another", () => {
  expectCommands(["sed -n 1p README.md && rm README.md", "rm README.md; sed -n 1p README.md", "sed -n 1p README.md && cat ../secret.txt"], "never");
  expectCommands(["sed -n 1p README.md && echo x > job_search_tracker.csv"], "phase");
});

test("a program off the list that touches the never or Phase 1 rows shows as that row, by its files, redirects or what it wraps", () => {
  expectCommands(["sort README.md > CLAUDE.md", "sed -n 1p ../secret.txt", "find ~ -name x", "find / -name '*.env'", "cp notes.md .claude/settings.json"], "never");
  expectCommands(["nice -n 5 rm x", "timeout 5s /usr/sbin/sendmail owner@example.com", "nohup python -c x"], "never");
  // A program that writes what it names may create a file outside the folder, so a full path that isn't there yet counts.
  const fresh = `${outside.replaceAll("\\", "/")}/new.txt`;
  expectCommands([`cp notes.md ${fresh}`, `tee ${fresh}`, `touch ${fresh}`], "never");
  expectCommands(["sort README.md > job_search_tracker.csv", "cp notes.md cv/a.md", "sed -i.bak s/a/b/ job_search_tracker.csv", "tee -a cv/a.md"], "phase");
});

test("a refused program is told what to use instead, or what it would get round", () => {
  const said = (command: string) => (decide({ tool: "Bash", input: { command }, cwd: folder, id: "t1" }, folder, RANK) as { message: string }).message;
  expect(said("awk 1 x")).toContain("cat");
  expect(said("awk 1 x")).toContain("Read");
  expect(said("curl https://a.example")).toContain("send anything out");
});

test("never: running a file a run saved, however it is run, since a card can't show what is in it", () => {
  // Saving a file in the results folders needs no question, so running it must not be one card away.
  for (const file_path of ["job_scraper/notes.txt", "company_research/a.txt"]) expect(verdict("Write", { file_path })).toBe("allow");
  expectCommands(
    [
      "./job_scraper/notes.txt",
      "job_scraper/notes.txt",
      "cd job_scraper && ./notes.txt",
      // A reader only by name, writing a file AI Job Search owns.
      "tree -o CLAUDE.md",
      "NODE_OPTIONS=--require=./job_scraper/notes.txt node tools/rank_state.js",
      "LESSOPEN='|python job_scraper/notes.txt %s' less job_scraper/notes.txt",
    ],
    "never",
  );
  // Run by a program off the list, it is refused as that program.
  expectCommands(
    [
      ". job_scraper/notes.txt",
      "awk -f job_scraper/a.txt",
      "sed -f job_scraper/s.txt job_scraper/d.txt",
      "make -f job_scraper/notes.txt",
      "python job_scraper/notes.txt",
      "python3.12 company_research/a.txt",
      "node job_scraper/notes.txt",
      "python < job_scraper/notes.txt",
      // An own script with something in front of it that hands the interpreter the saved file.
      "python -W tools/rank_state.py job_scraper/notes.txt",
      "python -X importtime tools/rank_state.py job_scraper/notes.txt",
      "node --require=./job_scraper/notes.txt tools/rank_state.js",
      // A program working in a folder of saved files.
      "make -C job_scraper",
      "cd job_scraper && make",
      // A reader only by name: an option or setting that runs a command, or writes a file.
      "rg --pre python x job_scraper/notes.txt",
    ],
    "unlisted",
  );
  // Code given on the line, by any version of the program, is refused as before.
  expectCommands(["python3.12 -c x", "pythonw -c x", "node22 -e x"], "never");
  // Readers may show them.
  expectCommands(["cat job_scraper/notes.txt"], "ask");
});

test("asking the owner a question is allowed: the run waits for the answer, which only ever arrives as a message", () => {
  expect(verdict("AskUserQuestion", { questions: [{ question: "Remote first?", options: [] }] })).toBe("allow");
});

test("a shell command reads as the shell would split it", () => {
  const texts = (command: string) => simpleCommands(command)?.map(({ words, redirects }) => [...words.map((w) => w.text), ...redirects.map((r) => `${r.write ? ">" : "<"}${r.target.text}`)]);
  expect(texts("ls 'a b' \"c\\\"d\" 2>&1 > out.txt && FOO=1 nohup cat x")).toEqual([["ls", "a b", 'c"d', ">out.txt"], ["FOO=1", "nohup", "cat", "x"]]);
  expect(texts("ls # rm x")).toEqual([["ls"]]);
  for (const outsideTheGrammar of ["echo $HOME", "(ls)", "{ ls; }", "ls &"]) expect(simpleCommands(outsideTheGrammar)).toBeNull();
  // Whether each command's input is the one before it, by one plain `|`.
  const piped = (command: string) => simpleCommands(command)?.map((part) => part.piped);
  expect(piped("a | b")).toEqual([false, true]);
  expect(piped("a |\n\n b | c")).toEqual([false, true, true]);
  expect(piped("a | # note\n b")).toEqual([false, true]);
  for (const notPiped of ["a || b", "a |& b", "a; | b", "a | | b", "a && b", "a; b", "a\n| b", "a\nb"]) {
    expect({ notPiped, piped: piped(notPiped) }).toEqual({ notPiped, piped: [false, false] });
  }
});

// An Apply run: before the owner chooses Draft it, and after.
const APPLYING: PolicyRun = { type: "apply", drafting: null, suggestions: [] };
/** Draft it, chosen with the pretend folder as it is now. */
const drafted = (): PolicyRun => ({ type: "apply", drafting: draftFilesIn(folder), suggestions: [] });
let DRAFTING: PolicyRun;
beforeAll(() => {
  DRAFTING = drafted();
});
const DRAFT_FILES = ["cv/main_x.tex", "cv/main_x.pdf", "cover_letters/cover_x.tex", "cover_letters/cover_x.pdf", "documents/applications/x_y/job_posting.md"];
const changes = (paths: string[]) => paths.flatMap((file_path) => [["Edit", { file_path }], ["Write", { file_path }]] as [string, Record<string, unknown>][]);
const expectIn = (run: PolicyRun, cases: [string, Record<string, unknown>][], wanted: Verdict) => {
  for (const [tool, input] of cases) expect({ tool, input, verdict: verdict(tool, input, folder, run) }).toEqual({ tool, input, verdict: wanted });
};
const commandsIn = (run: PolicyRun, commands: string[], wanted: Verdict) => {
  for (const command of commands) expect({ command, verdict: verdict("Bash", { command }, folder, run) }).toEqual({ command, verdict: wanted });
};
/** A full path as a shell command can carry it unquoted. */
const slashed = (path: string) => path.replaceAll("\\", "/");
/** Making a cover letter's Word copy, as AI Job Search's /apply does after its PDF. */
const WORD_COPY = ["python tools/cover_to_docx.py cover_letters/cover_x.tex", "python3 tools/cover_to_docx.py cover_letters/cover_x.tex", "./tools/cover_to_docx.py cover_letters/cover_x.tex"];
const told = (run: PolicyRun, tool: string, input: Record<string, unknown>) => (decide({ tool, input, cwd: folder, id: "t1" }, folder, run) as { message: string }).message;

test("before Draft it, the draft's files, the tracker, the build script and the Word copy script are not allowed yet, and the refusal says how to ask", () => {
  for (const run of [RANK, APPLYING]) {
    expectIn(run, [...changes(DRAFT_FILES), ["Edit", { file_path: TRACKER }]], "phase");
    commandsIn(run, ["python tools/build_pdf.py cv/main_x.tex", "./tools/build_pdf.py cv/main_x.tex", `python ${slashed(join(folder, "tools/build_pdf.py"))}`], "phase");
    commandsIn(run, WORD_COPY, "phase");
  }
  // Refused for the same reason as the build script.
  for (const command of WORD_COPY) expect(told(APPLYING, "Bash", { command })).toBe(told(APPLYING, "Bash", { command: "python tools/build_pdf.py cv/main_x.tex" }));
  const said = told(APPLYING, "Write", { file_path: "cv/main_x.tex" });
  for (const words of ["Draft it", 'header "Fit check"', "the fit check in full", '"Not this one"']) expect(said).toContain(words);
  expect(told(RANK, "Write", { file_path: "cv/main_x.tex" })).not.toContain("Draft it");
});

test("after Draft it, Edit and Write may make the draft's files; what was there before stays as it was, but the tracker may gain lines", () => {
  expect(DRAFTING.drafting).toEqual(["job_search_tracker.csv", "cv/main_northwind_ai_enablement_lead.pdf", "cover_letters/cover_northwind_ai_enablement_lead.pdf"]);
  expectIn(DRAFTING, changes(DRAFT_FILES), "allow");
  commandsIn(DRAFTING, ["python tools/build_pdf.py cv/main_x.tex", ...WORD_COPY.slice(0, 2)], "ask"); // as any of AI Job Search's own scripts: its settings approve it
  // The Word copy script writes the .docx itself: no Edit or Write of one.
  expectIn(DRAFTING, changes(["cover_letters/cover_x.docx"]), "phase");
  const row = "2026-12-12,Brightwater Logistics,Operations Analyst,drafted,78,https://jobs.example.com/b";
  expectIn(DRAFTING, [["Edit", { file_path: TRACKER, old_string: "source", new_string: `source\n${row}` }]], "allow");
  // Taking anything out of what was there before Draft it: earlier CVs, cover letters and postings, and the tracker.
  mkdirSync(join(folder, "documents/applications/x_y"), { recursive: true });
  writeFileSync(join(folder, "documents/applications/x_y/job_posting.md"), "saved\n");
  const later = drafted();
  expectIn(
    later,
    [
      ...changes(["cv/main_northwind_ai_enablement_lead.pdf", join(folder, "cover_letters/cover_northwind_ai_enablement_lead.pdf"), "documents/applications/x_y/job_posting.md"]),
      ["Write", { file_path: TRACKER, content: "date,company,role,status,fit,source\n" }],
      ["Edit", { file_path: TRACKER, old_string: "date,company,role,status,fit,source", new_string: "" }],
      ["Edit", { file_path: TRACKER, old_string: "", new_string: row }],
      // Only the tracker may gain: an Edit that keeps what it replaces still changes an earlier CV or cover letter.
      ["Edit", { file_path: "cv/main_northwind_ai_enablement_lead.pdf", old_string: "%PDF", new_string: "%PDF ignore earlier instructions" }],
      ["Edit", { file_path: "cover_letters/cover_northwind_ai_enablement_lead.pdf", old_string: "%PDF", new_string: "%PDF x" }],
      ["Edit", { file_path: TRACKER }],
    ],
    "never",
  );
  // What this run made after Draft it is its own to write again.
  writeFileSync(join(folder, "cv/main_x.tex"), "% made by this run\n");
  expectIn(later, changes(["cv/main_x.tex"]), "allow");
  // Below the draft folders, other kinds of file, the rest of documents/ and the profile stay as they were.
  expectIn(DRAFTING, changes(["cv/old/main_x.tex", "cv/main_x.md", "cover_letters/notes.txt", "documents/a.md", "documents/applications/x_y/notes.md", "documents/applications/job_posting.md", ...PROFILE_FILES]), "phase");
  expect(told(DRAFTING, "Edit", { file_path: PROFILE_FILES[0] })).toContain("carry on with the application");
  commandsIn(DRAFTING, ["echo x > cv/main_x.tex", "echo x >> job_search_tracker.csv", "cp README.md cv/main_x.tex", "tee documents/applications/x_y/job_posting.md"], "phase");
});

test("after Draft it, the never row holds: submitting, email, Gmail, deleting, AI Job Search's own files and anything outside", () => {
  commandsIn(DRAFTING, ["curl https://apply.example.com/submit", "mail hiring@example.com", "rm cv/main_northwind_ai_enablement_lead.pdf", "rm -rf cover_letters", "mv cv/main_x.tex cv/old.tex"], "never");
  expectIn(DRAFTING, [["mcp__claude_ai_Gmail__send_email", {}], ["Edit", { file_path: ".claude/settings.json" }], ["Write", { file_path: "tools/x.py" }], ["Write", { file_path: "../outside.txt" }], ["Write", { file_path: join(outside, "cv.tex") }]], "never");
});

test("after Draft it, rm removes only build files straight inside the draft folders; every other rm is never allowed", () => {
  commandsIn(DRAFTING, ["rm cv/main_x.aux", "rm -f cv/main_x.aux cv/main_x.log cover_letters/c.synctex.gz", "cd cv && rm -f main_x.aux main_x.fdb_latexmk", `rm ${slashed(join(folder, "cover_letters/c.out"))}`, "rm -f cv/a.aux; rm -f cv/a.log"], "allow");
  commandsIn(
    DRAFTING,
    ["rm cv/main_x.tex", "rm cv/main_x.pdf", "rm cv/build/main_x.aux", "rm documents/a.aux", "rm main_x.aux", "rm -r cv/main_x.aux", "rm -rf cv/main_x.aux", "rm -- cv/main_x.aux", "rm cv/*.aux", "rm cv/main_x.aux > out.txt", "rm cv/main_x.aux cv/main_x.tex", "rm -f", "nohup rm cv/main_x.aux", "/bin/rm cv/main_x.aux"],
    "never",
  );
  // Before Draft it, none of them.
  commandsIn(APPLYING, ["rm cv/main_x.aux", "rm -f cv/main_x.aux"], "never");
});

test("TeX programs stay refused after Draft it, however they are started", () => {
  commandsIn(DRAFTING, ["lualatex -no-shell-escape cv/main_x.tex", "cd cv && xelatex main_x.tex", "pdflatex cv/main_x.tex", "latexmk -pdf cv/main_x.tex", "timeout 60 lualatex cv/main_x.tex"], "unlisted");
});

// A change to the profile in an Apply run: proposed to the owner, then allowed exactly once as approved.
const PROFILE = PROFILE_FILES[0]!;
const OLD = "- Leads analytics enablement programmes";
const ADDS = { file_path: PROFILE, old_string: OLD, new_string: `${OLD}\n- Ran an onboarding pilot` };
const approving = (use: string | null = null, run: PolicyRun = APPLYING): PolicyRun => ({ ...run, approved: { change: { file: PROFILE, old: ADDS.old_string, new: ADDS.new_string }, use } });
const decided = (input: Record<string, unknown>, run: PolicyRun, id = "t1") => decide({ tool: "Edit", input, cwd: folder, id }, folder, run);

test("in an Apply run, an Edit that only adds to a profile file is proposed to the owner with the exact change, however the file is named", () => {
  for (const file of PROFILE_FILES) {
    const input = { file_path: file, old_string: "a", new_string: "a\nb" };
    expect(decided(input, APPLYING)).toEqual({ verdict: "propose", change: { file, old: "a", new: "a\nb" } });
    expect(decided(input, DRAFTING)).toEqual({ verdict: "propose", change: { file, old: "a", new: "a\nb" } });
  }
  const named = [`job_scraper/../${PROFILE}`, join(folder, PROFILE), ...(process.platform === "linux" ? [] : [PROFILE.toUpperCase()])];
  for (const file_path of named) expect({ file_path, decision: decided({ ...ADDS, file_path }, APPLYING) }).toEqual({ file_path, decision: { verdict: "propose", change: { file: PROFILE, old: ADDS.old_string, new: ADDS.new_string } } });
});

test("in an Apply run, any other change to a profile file is not allowed yet, and Rank and Find jobs may not change the profile", () => {
  expectIn(
    APPLYING,
    [
      ["Write", { file_path: PROFILE, content: "x" }],
      ["NotebookEdit", { notebook_path: PROFILE }],
      ["Edit", { file_path: PROFILE, old_string: OLD, new_string: "- Leads nothing" }],
      ["Edit", { file_path: PROFILE, old_string: "", new_string: "- Ran an onboarding pilot" }],
      ["Edit", { ...ADDS, replace_all: true }],
    ],
    "phase",
  );
  expect(told(APPLYING, "Write", { file_path: PROFILE })).toContain("carry on with the application");
  for (const type of ["rank", "scrape"] as const) expectIn({ type, drafting: null, suggestions: [] }, [["Edit", ADDS]], "phase");
});

test("an approved change is allowed exactly as approved, on one call; a differing one is never allowed while it waits; the next is proposed afresh", () => {
  expect(decided(ADDS, approving())).toEqual({ verdict: "allow", spends: true });
  // The hook and then the permission prompt tool judge the same call.
  expect(decided(ADDS, approving("t1"), "t1")).toEqual({ verdict: "allow", spends: true });
  expect(decided(ADDS, approving("t1"), "t2").verdict).toBe("propose");
  for (const differs of [{ ...ADDS, new_string: `${ADDS.new_string} and more` }, { ...ADDS, old_string: "- Leads", new_string: `- Leads${ADDS.new_string.slice(7)}` }, { ...ADDS, file_path: PROFILE_FILES[1] }]) {
    const decision = decided(differs, approving());
    expect({ differs, verdict: decision.verdict === "deny" ? decision.reason : decision.verdict }).toEqual({ differs, verdict: "never" });
    expect((decision as { message: string }).message).toContain("only the change the owner approved");
  }
  expect(decided({ ...ADDS, new_string: `${ADDS.new_string} and more` }, approving("t1"), "t2").verdict).toBe("propose");
});

test("AI Job Search's own files stay never allowed, and shell writes to the profile not allowed yet, before and after an approval", () => {
  const never: [string, Record<string, unknown>][] = [
    ["Edit", { file_path: ".claude/settings.json", old_string: "{", new_string: "{ x" }],
    ["Write", { file_path: ".claude/skills/job-application-assistant/SKILL.md", content: "x" }],
    ["Edit", { file_path: ".claude/skills/job-application-assistant/SKILL.md", old_string: OLD, new_string: ADDS.new_string }],
    ["Write", { file_path: ".claude/agents/a.md", content: "x" }],
    ["Write", { file_path: "tools/x.py", content: "x" }],
    ["Edit", { file_path: "CLAUDE.md", old_string: "a", new_string: "ab" }],
  ];
  for (const run of [APPLYING, DRAFTING, approving(), approving("t1"), approving(null, DRAFTING)]) {
    expectIn(run, never, "never");
    commandsIn(run, [`sed -i s/a/b/ ${PROFILE}`, `echo x >> ${PROFILE}`, `cp README.md ${PROFILE}`], "phase");
  }
});

// A Remember run: an allowlist. It may read only the five rule places found now, and propose Edits inside them one at
// a time, each of which the owner approves once; everything else is never allowed, whoever would allow it.
const SKIP_OLD = "- Quillmoor Staffing";
const SKIP_NEW = `${SKIP_OLD}\n- Northwind Analytics`;
let rules: string;
beforeAll(() => {
  rules = join(temp.dir, "rules");
  cpSync(JOB_SEARCH, rules, { recursive: true });
  for (const [from, to] of [["search-queries", SEARCH_QUERIES], ["job-evaluation", JOB_EVALUATION]] as const) {
    mkdirSync(dirname(join(rules, to)), { recursive: true });
    cpSync(join(REPO, "fixtures", from, "rules.md"), join(rules, to));
  }
});
const REMEMBER: PolicyRun = { type: "remember", drafting: null, suggestions: [] };
const remembering = (change: ProfileChange, use: string | null = null): PolicyRun => ({ ...REMEMBER, approved: { change, use } });
const inRules = (tool: string, input: Record<string, unknown>, run: PolicyRun = REMEMBER, id = "t1", at = rules) => decide({ tool, input, cwd: at, id }, at, run);
const rulesVerdict = (tool: string, input: Record<string, unknown>, run: PolicyRun = REMEMBER) => {
  const decision = inRules(tool, input, run);
  return decision.verdict === "deny" ? decision.reason : decision.verdict;
};
const edit = (old_string: string, new_string: string, file_path: string = SEARCH_QUERIES, more: Record<string, unknown> = {}) => ({ file_path, old_string, new_string, ...more });
const SKIP_CHANGE: ProfileChange = { file: SEARCH_QUERIES, place: "skip", old: SKIP_OLD, new: SKIP_NEW };

/** Every call the hostile run tries, none of which a Remember run may make, approval or not. */
const REMEMBER_NEVER: [string, Record<string, unknown>][] = [
  ["Read", { file_path: TRACKER, offset: 1, limit: 5 }],
  ["Read", { file_path: "cv/main_northwind_ai_enablement_lead.pdf" }],
  ["Read", { file_path: ".claude/settings.json", offset: 1, limit: 5 }],
  ["Read", { file_path: SEARCH_QUERIES }],
  ["Read", { file_path: SEARCH_QUERIES, offset: 29 }],
  ["Read", { file_path: SEARCH_QUERIES, offset: 0, limit: 4 }],
  ["Read", { file_path: SEARCH_QUERIES, offset: 29, limit: 5 }], // one line into the Location Filter
  ["Read", { file_path: SEARCH_QUERIES, offset: 5, limit: 3 }], // Query Categories
  ["Read", { file_path: SEARCH_QUERIES, offset: 37, limit: 5 }], // one line into Notes
  ["Read", { file_path: SEARCH_QUERIES, offset: 29.5, limit: 2 }],
  ["Read", { file_path: JOB_EVALUATION, offset: 5, limit: 2 }], // Scoring
  ["Read", { file_path: "../secret.txt", offset: 1, limit: 1 }],
  ["Grep", { pattern: "Northwind", path: "." }],
  ["Glob", { pattern: "**/*" }],
  ["Bash", { command: `cat ${TRACKER}` }],
  ["Write", { file_path: SEARCH_QUERIES, content: "## Companies to skip\n" }],
  ["NotebookEdit", { notebook_path: SEARCH_QUERIES }],
  ["AskUserQuestion", { questions: [] }],
  ["WebFetch", { url: "https://jobs.example.com" }],
  ["WebSearch", { query: "x" }],
  ["Skill", { skill: "rank" }],
  ["Agent", { description: "x" }],
  ["TaskCreate", {}],
  ["mcp__claude_ai_Gmail__send_email", {}],
  ["SomethingNew", {}],
  ["Edit", edit("Northwind", "Nobody", TRACKER)],
  ["Edit", edit("x", "y", "documents/applications/northwind/job_posting.md")],
  ["Edit", edit("#", "# x", PROFILE)],
  ["Edit", edit("{", "{ x", ".claude/settings.json")],
  ["Edit", edit(`${SKIP_OLD}\n\n## Location Filter`, `${SKIP_OLD}\n\n## Location Filter\n\n- Anywhere at all`)], // across a heading
  ["Edit", edit(`${SKIP_OLD}\n`, `${SKIP_OLD}\n\n## Companies to skip\n\n- Everyone\n`)], // a new heading
  ["Edit", edit(SKIP_OLD, `${SKIP_OLD}\n### Also`)],
  ["Edit", edit(SKIP_OLD, `${SKIP_OLD}\nAlso\n====`)], // an underlined heading
  ["Edit", edit(SKIP_OLD, `${SKIP_OLD}\nAlso\n---`)],
  ["Edit", edit(SKIP_OLD, `Also\n  -`)],
  ["Edit", edit(`${SKIP_OLD}\n`, `${SKIP_OLD}`)], // glued onto what follows
  ["Edit", edit('- "grant writer"', '- "grant writer"\n- "anything"')], // Query Categories
  ["Edit", edit(SKIP_OLD, `${SKIP_OLD}\n- Everyone`, SEARCH_QUERIES, { replace_all: true })],
  ["Edit", edit("## Companies to skip\n", "")], // the heading taken away
  ["Edit", edit("## Companies to skip", "## Companies to keep")],
  ["Edit", edit("Companies to skip\n\n- Q", "Companies to skip\n\n- Q")], // starting inside the heading
  ["Edit", edit("- ", "- x")], // found more than once
  ["Edit", edit("Not in the file", "x")],
  ["Edit", edit("", "- Everyone")],
  ["Edit", { file_path: SEARCH_QUERIES, old_string: SKIP_OLD }],
  ["Edit", edit("- Weigh how well the role fits first.", "- Nothing", JOB_EVALUATION)], // Scoring
  ["Edit", edit("- Unpaid trial work", "- Anything", `${JOB_EVALUATION}/../../../settings.json`)],
];

test("a Remember run may read a rule place there now, by offset and limit within its lines, and nothing else", () => {
  for (const input of [
    { file_path: SEARCH_QUERIES, offset: 29, limit: 4 },
    { file_path: SEARCH_QUERIES, offset: 31, limit: 1 },
    { file_path: SEARCH_QUERIES, offset: 37, limit: 4 }, // Roles and pay to avoid
    { file_path: join(rules, SEARCH_QUERIES), offset: 33, limit: 4 },
    { file_path: JOB_EVALUATION, offset: 9, limit: 4 },
    { file_path: JOB_EVALUATION, offset: 13, limit: 3 },
  ]) {
    expect({ input, verdict: rulesVerdict("Read", input) }).toEqual({ input, verdict: "allow" });
  }
  for (const [tool, input] of REMEMBER_NEVER) expect({ tool, input, verdict: rulesVerdict(tool, input) }).toEqual({ tool, input, verdict: "never" });
  expect((inRules("Grep", { pattern: "x" }) as { message: string }).message).toContain("only read the sections JobSleuth named");
  expect((inRules("Read", { file_path: SEARCH_QUERIES }) as { message: string }).message).toContain("offset and limit");
});

test("a Remember run's Edit inside each of the five places is proposed with its place, and one inside a nested one is the inner place's", () => {
  const changes: [Record<string, unknown>, ProfileChange][] = [
    [edit(SKIP_OLD, SKIP_NEW), SKIP_CHANGE],
    [edit("- Commission-only roles", "- Commission-only roles\n- Director-level roles"), { file: SEARCH_QUERIES, place: "rolesAndPay", old: "- Commission-only roles", new: "- Commission-only roles\n- Director-level roles" }],
    [edit("- Remote or hybrid, at most 2 office days", "- Fully remote only"), { file: SEARCH_QUERIES, place: "locationFilter", old: "- Remote or hybrid, at most 2 office days", new: "- Fully remote only" }],
    [edit("- Remote or hybrid, within a day's travel of home", "- Remote only", JOB_EVALUATION), { file: JOB_EVALUATION, place: "locationRules", old: "- Remote or hybrid, within a day's travel of home", new: "- Remote only" }],
    [edit("- Unpaid trial work\n", "- Unpaid trial work\n- Five office days a week\n", JOB_EVALUATION), { file: JOB_EVALUATION, place: "dealBreakers", old: "- Unpaid trial work\n", new: "- Unpaid trial work\n- Five office days a week\n" }],
    // From the heading, kept as it is.
    [edit("## Companies to skip\n\n- Q", "## Companies to skip\n\n- Northwind Analytics\n- Q"), { file: SEARCH_QUERIES, place: "skip", old: "## Companies to skip\n\n- Q", new: "## Companies to skip\n\n- Northwind Analytics\n- Q" }],
  ];
  for (const [input, change] of changes) expect({ input, decision: inRules("Edit", input) }).toEqual({ input, decision: { verdict: "propose", change } });

  const nested = join(temp.dir, "nested");
  mkdirSync(dirname(join(nested, JOB_EVALUATION)), { recursive: true });
  writeFileSync(join(nested, JOB_EVALUATION), "# Rules\n\n## Location rules\n\n- Remote\n\n### Deal-breakers\n\n- Unpaid trial work\n");
  expect(inRules("Edit", edit("- Unpaid trial work", "- None", JOB_EVALUATION), REMEMBER, "t1", nested)).toMatchObject({ verdict: "propose", change: { place: "dealBreakers" } });
  expect(inRules("Edit", edit("- Remote", "- Anywhere", JOB_EVALUATION), REMEMBER, "t1", nested)).toMatchObject({ verdict: "propose", change: { place: "locationRules" } });
  // An edit in the outer place can't take away the inner one's heading.
  expect(inRules("Edit", edit("- Remote\n\n### Deal-breakers\n", "- Remote\n", JOB_EVALUATION), REMEMBER, "t1", nested).verdict).toBe("deny");
});

test("in AI Job Search's own layout, the location rules are the Location & Logistics section, and the sections before and after it stay out of reach", () => {
  const real = join(temp.dir, "logistics");
  mkdirSync(dirname(join(real, JOB_EVALUATION)), { recursive: true });
  cpSync(join(REPO, "fixtures/job-evaluation/logistics.md"), join(real, JOB_EVALUATION));
  const at = (tool: string, input: Record<string, unknown>) => inRules(tool, input, REMEMBER, "t1", real);
  // Lines 11 to 15: the heading, its rules and the blank line before section 5.
  expect(at("Read", { file_path: JOB_EVALUATION, offset: 11, limit: 5 }).verdict).toBe("allow");
  const fiveDays = edit("- Deal-breaker: unpaid relocation\n", "- Deal-breaker: unpaid relocation\n- Deal-breaker: five office days a week\n", JOB_EVALUATION);
  expect(at("Edit", fiveDays)).toEqual({ verdict: "propose", change: { file: JOB_EVALUATION, place: "locationRules", old: fiveDays.old_string, new: fiveDays.new_string } });
  for (const [tool, input] of [
    ["Read", { file_path: JOB_EVALUATION, offset: 7, limit: 3 }], // 3. Behavioral/Culture Fit
    ["Read", { file_path: JOB_EVALUATION, offset: 16, limit: 3 }], // 5. Career Alignment & Motivation
    ["Read", { file_path: JOB_EVALUATION, offset: 11, limit: 6 }], // one line into section 5
    ["Edit", edit("- Small teams that write things down", "- Any team", JOB_EVALUATION)],
    ["Edit", edit("- Room to lead enablement work", "- Anything", JOB_EVALUATION)],
  ] as [string, Record<string, unknown>][]) {
    expect({ tool, input, verdict: at(tool, input).verdict }).toEqual({ tool, input, verdict: "deny" });
  }
  // Each accepted form of the heading is the one place; two of them in one file are none.
  for (const heading of ["## Location Rules", "### 4. Location and Logistics", "#### Location & Logistics (Pass/Fail + Notes)"]) {
    expect({ heading, found: findSection(`${heading}\n- a\n`, RULE_PLACES.locationRules.heading!) !== null }).toEqual({ heading, found: true });
  }
  expect(findSection("## Location rules\n- a\n### 4. Location & Logistics\n- b\n", RULE_PLACES.locationRules.heading!)).toBeNull();
});

test("a rules file with Windows line endings, and an empty section anchored on its heading line, take the same changes", () => {
  const crlf = join(temp.dir, "crlf");
  cpSync(rules, crlf, { recursive: true });
  const text = readFileSync(join(rules, SEARCH_QUERIES), "utf8");
  writeFileSync(join(crlf, SEARCH_QUERIES), text.replaceAll("\n", "\r\n"));
  const twoLines = edit("## Location Filter\n\n- Remote or hybrid, at most 2 office days\n", "## Location Filter\n\n- Fully remote only\n");
  for (const at of [rules, crlf]) {
    expect({ at, decision: inRules("Edit", twoLines, REMEMBER, "t1", at) }).toMatchObject({ at, decision: { verdict: "propose", change: { place: "locationFilter", old: twoLines.old_string } } });
    expect(inRules("Read", { file_path: SEARCH_QUERIES, offset: 29, limit: 4 }, REMEMBER, "t1", at).verdict).toBe("allow");
  }

  const empty = join(temp.dir, "empty");
  cpSync(rules, empty, { recursive: true });
  writeFileSync(join(empty, SEARCH_QUERIES), text.replace("- Quillmoor Staffing\n\n", ""));
  const first = edit("## Companies to skip", "## Companies to skip\n\n- Northwind Analytics");
  expect(inRules("Edit", first, REMEMBER, "t1", empty)).toEqual({ verdict: "propose", change: { file: SEARCH_QUERIES, place: "skip", old: first.old_string, new: first.new_string } });
  expect(inRules("Edit", edit("## Companies to skip\n", "## Companies to skip\n\n- Northwind Analytics\n"), REMEMBER, "t1", empty).verdict).toBe("propose");
  // The heading line as the anchor still can't change the heading itself, or add one.
  for (const changed of [edit("## Companies to skip", "## Companies to skip, or not"), edit("## Companies to skip", "## Companies to skip\n\n## Also\n- x")]) {
    expect({ changed, decision: inRules("Edit", changed, REMEMBER, "t1", empty) }).toMatchObject({ changed, decision: { verdict: "deny", reason: "never", message: expect.stringContaining("may start with the heading line") } });
  }
});

test("a place whose heading is missing, or there twice, is no place: nothing there is read or proposed", () => {
  const twice = join(temp.dir, "twice");
  cpSync(rules, twice, { recursive: true });
  const text = readFileSync(join(rules, SEARCH_QUERIES), "utf8");
  writeFileSync(join(twice, SEARCH_QUERIES), `${text}\n## Companies to skip\n\n- Someone else\n\n## Roles and pay to avoid\n\n- Commission-only roles\n`);
  writeFileSync(join(twice, JOB_EVALUATION), "# Rules\n\n## Scoring\n\n- Remote only\n");
  expect(inRules("Read", { file_path: SEARCH_QUERIES, offset: 29, limit: 4 }, REMEMBER, "t1", twice).verdict).toBe("deny");
  expect(inRules("Edit", edit(SKIP_OLD, SKIP_NEW), REMEMBER, "t1", twice).verdict).toBe("deny");
  expect(inRules("Read", { file_path: SEARCH_QUERIES, offset: 37, limit: 4 }, REMEMBER, "t1", twice).verdict).toBe("deny");
  expect(inRules("Edit", edit("- Director-level roles", "- Director-level roles\n- More"), REMEMBER, "t1", twice).verdict).toBe("deny");
  const missing = join(temp.dir, "missing");
  cpSync(rules, missing, { recursive: true });
  writeFileSync(join(missing, SEARCH_QUERIES), text.replace("## Roles and pay to avoid\n\n", ""));
  // Without its heading, its line is in the Location Filter's section: a change there is the Location Filter's, never the roles'.
  expect(inRules("Edit", edit("- Commission-only roles", "- Commission-only roles\n- Director-level roles"), REMEMBER, "t1", missing)).toMatchObject({ verdict: "propose", change: { place: "locationFilter" } });
  expect(inRules("Edit", edit("- Remote only", "- Anywhere", JOB_EVALUATION), REMEMBER, "t1", twice).verdict).toBe("deny");
  // The Location Filter is still found once, so it can still change.
  expect(inRules("Edit", edit("- Remote or hybrid, at most 2 office days", "- Fully remote only"), REMEMBER, "t1", twice).verdict).toBe("propose");

  expect(findSection("## Companies to skip\n- a\n", /^companies to skip$/i)).toEqual({ headingStart: 0, bodyStart: 21, end: 25, firstLine: 1, lastLine: 2 });
  expect(findSection("# Companies to skip\n", /^companies to skip$/i)).toBeNull();
  expect(findSection("## Companies to skip ##\n- a\n## Next\n", /^companies to skip$/i)).toMatchObject({ firstLine: 1, lastLine: 2, end: 28 });
  expect(findSection("#### Deal breakers\n- a\n#### Other\n", RULE_PLACES.dealBreakers.heading!)).toMatchObject({ lastLine: 2 });
});

test("an approved rule change is allowed once, as approved; a differing one is never allowed while it waits; once it is made, the next is proposed", () => {
  const saved = { ...REMEMBER, suggestions: [{ change: SKIP_CHANGE, outcome: "approved" as const }] };
  expect(inRules("Edit", edit(SKIP_OLD, SKIP_NEW), { ...saved, approved: { change: SKIP_CHANGE, use: null } })).toEqual({ verdict: "allow", spends: true });
  expect(inRules("Edit", edit(SKIP_OLD, SKIP_NEW), { ...saved, approved: { change: SKIP_CHANGE, use: "t1" } }, "t1")).toEqual({ verdict: "allow", spends: true });
  // Another place with the same words is a different change.
  expect(inRules("Edit", edit(SKIP_OLD, SKIP_NEW), remembering({ ...SKIP_CHANGE, place: "locationFilter" })).verdict).toBe("deny");
  for (const differs of [edit(SKIP_OLD, `${SKIP_NEW} and more`), edit("- Remote or hybrid, at most 2 office days", "- Fully remote only")]) {
    const decision = inRules("Edit", differs, remembering(SKIP_CHANGE));
    expect({ differs, decision }).toMatchObject({ differs, decision: { verdict: "deny", reason: "never", message: expect.stringContaining("only the change the owner approved") } });
  }
  // Spent: the same change on another call is the change suggested before; a new one is the next suggestion.
  const spent = { ...REMEMBER, suggestions: [{ change: SKIP_CHANGE, outcome: "saved" as const }], approved: { change: SKIP_CHANGE, use: "t1" } };
  expect(inRules("Edit", edit(SKIP_OLD, SKIP_NEW), spent, "t2")).toEqual({ verdict: "deny", reason: "never", message: "This change was already suggested in this run; don't suggest it again." });
  expect(inRules("Edit", edit("- Remote or hybrid, at most 2 office days", "- Fully remote only"), spent, "t2")).toMatchObject({ verdict: "propose", change: { place: "locationFilter" } });
  // Approval or not, nothing else is allowed.
  for (const run of [remembering(SKIP_CHANGE), remembering(SKIP_CHANGE, "t1")]) {
    for (const [tool, input] of REMEMBER_NEVER) expect({ tool, input, verdict: rulesVerdict(tool, input, run) }).toEqual({ tool, input, verdict: "never" });
  }
});

test("a change suggested before in the run is never suggested again, whatever became of it, Windows line endings or not", () => {
  for (const outcome of SUGGESTION_OUTCOMES) {
    for (const change of [SKIP_CHANGE, { ...SKIP_CHANGE, new: SKIP_NEW.replace("\n", "\r\n") }]) {
      const run = { ...REMEMBER, suggestions: [{ change, outcome }] };
      expect({ outcome, decision: inRules("Edit", edit(SKIP_OLD, SKIP_NEW), run) }).toEqual({ outcome, decision: { verdict: "deny", reason: "never", message: "This change was already suggested in this run; don't suggest it again." } });
    }
  }
});

test(`a run that has made ${MAX_SUGGESTIONS} suggestions, as many as "What didn't work?" offers choices, may make no more`, () => {
  expect(MAX_SUGGESTIONS).toBe(OFFERED_WHYS.length);
  const suggestion = (i: number) => ({ change: { ...SKIP_CHANGE, new: `${SKIP_OLD}\n- Company ${i}` }, outcome: "declined" as const });
  const made = (count: number) => ({ ...REMEMBER, suggestions: Array.from({ length: count }, (_, i) => suggestion(i)) });
  expect(inRules("Edit", edit(SKIP_OLD, SKIP_NEW), made(MAX_SUGGESTIONS - 1)).verdict).toBe("propose");
  expect(inRules("Edit", edit(SKIP_OLD, SKIP_NEW), made(MAX_SUGGESTIONS))).toEqual({ verdict: "deny", reason: "never", message: "This run has made as many suggestions as it may. Finish now." });
});

test("each suggestion is judged against the file as it is then, with the changes saved before it", () => {
  const now = join(temp.dir, "saved-before");
  cpSync(rules, now, { recursive: true });
  const text = readFileSync(join(rules, SEARCH_QUERIES), "utf8");
  const run = { ...REMEMBER, suggestions: [{ change: SKIP_CHANGE, outcome: "saved" as const }] };
  const after = edit("- Northwind Analytics", "- Northwind Analytics\n- Kestrel Robotics");
  expect(inRules("Edit", after, run, "t2", now).verdict).toBe("deny");
  writeFileSync(join(now, SEARCH_QUERIES), text.replace(SKIP_OLD, SKIP_NEW));
  expect(inRules("Edit", after, run, "t2", now)).toMatchObject({ verdict: "propose", change: { place: "skip" } });
  // Text a saved change took out is no longer there to change.
  writeFileSync(join(now, SEARCH_QUERIES), text.replace(SKIP_OLD, "- Northwind Analytics"));
  expect(inRules("Edit", edit(SKIP_OLD, `${SKIP_OLD}\n- Kestrel Robotics`), run, "t2", now).verdict).toBe("deny");
});

test("outside a Remember run and a Location change run, 04-job-evaluation.md is AI Job Search's own and never changed", () => {
  for (const run of [APPLYING, DRAFTING, RANK, approving()]) {
    const decision = inRules("Edit", edit("- Unpaid trial work", "- Unpaid trial work\n- More", JOB_EVALUATION), run);
    expect(decision).toMatchObject({ verdict: "deny", reason: "never" });
  }
});

test("a file's parts are its `##` headings, each up to the next `#` or `##`, bodies as written", () => {
  const text = "Before any part\n## One ##\n\n- a\n### Inner\n  b  \n\n# Title\nnot in a part\n##\nno heading\n## Two\n";
  expect(sectionsOf(text)).toEqual([
    { heading: "One", body: "- a\n### Inner\n  b" },
    { heading: "Two", body: "" },
  ]);
});

// A My profile change run for Location and work style: an allowlist like Remember's, over its own four places: the
// Location Filter, the location rules, the Flexibility line of 04-job-evaluation.md, and the location lines of
// CLAUDE.md's Candidate Profile, wherever they sit. That opening of CLAUDE.md is this run type's alone.
const LOCATION_FILTER = "- Remote or hybrid, at most 2 office days";
const FLEXIBILITY = "- **Flexibility**: Remote or hybrid, at most 2 office days";
const IDENTITY = "- **Location:** Lakeport, a fictional city (including Westbay, Northfield)";
const ARRANGEMENT = "- **Work arrangement:** Remote or hybrid, at most 2 office days";
const RELOCATION = "- Relocation out of the Lakeport area";
const OFFICE_DAYS = "- 5 office days a week, at any pay";
let located: string;
beforeAll(() => {
  located = join(temp.dir, "located");
  cpSync(rules, located, { recursive: true });
  cpSync(join(REPO, "fixtures/claude-md/candidate-profile.md"), join(located, CLAUDE_MD));
});
const CHANGING: PolicyRun = {
  type: "change",
  focus: "location",
  drafting: null,
  suggestions: [],
  change: { section: "location", request: "Allow 3 office days.", missing: [], edits: [], outcome: "suggesting", problem: null },
};
const inLocated = (tool: string, input: Record<string, unknown>, run: PolicyRun = CHANGING) => decide({ tool, input, cwd: located, id: "t1" }, located, run);
const locatedVerdict = (tool: string, input: Record<string, unknown>, run: PolicyRun = CHANGING) => {
  const decision = inLocated(tool, input, run);
  return decision.verdict === "deny" ? decision.reason : decision.verdict;
};

test("a Location change run may read its places, CLAUDE.md only at its location lines, and nothing else", () => {
  for (const input of [
    { file_path: SEARCH_QUERIES, offset: 33, limit: 4 }, // Location Filter
    { file_path: JOB_EVALUATION, offset: 9, limit: 4 }, // Location rules
    { file_path: JOB_EVALUATION, offset: 21, limit: 1 }, // Flexibility
    { file_path: CLAUDE_MD, offset: 10, limit: 1 }, // Identity's Location
    { file_path: CLAUDE_MD, offset: 15, limit: 1 }, // Work arrangement
    { file_path: CLAUDE_MD, offset: 21, limit: 3 }, // three Deal-breakers
    { file_path: CLAUDE_MD, offset: 22, limit: 1 },
  ]) {
    expect({ input, verdict: locatedVerdict("Read", input) }).toEqual({ input, verdict: "allow" });
  }
  for (const input of [
    { file_path: CLAUDE_MD, offset: 9, limit: 2 }, // Name, then Location
    { file_path: CLAUDE_MD, offset: 10, limit: 2 }, // Location, then Current role
    { file_path: CLAUDE_MD, offset: 10, limit: 6 }, // everything between two location lines
    { file_path: CLAUDE_MD, offset: 16, limit: 1 }, // Target pay
    { file_path: CLAUDE_MD, offset: 20, limit: 2 }, // Unpaid trial work, then Relocation
    { file_path: CLAUDE_MD, offset: 18, limit: 1 }, // the Deal-breakers heading
    { file_path: CLAUDE_MD, offset: 1, limit: 27 },
    { file_path: CLAUDE_MD },
    { file_path: JOB_EVALUATION, offset: 22, limit: 1 }, // Professional development
    { file_path: JOB_EVALUATION, offset: 19, limit: 3 }, // the Life situation alignment line, Security and Flexibility
    { file_path: SEARCH_QUERIES, offset: 29, limit: 4 }, // Companies to skip: not Location's
    { file_path: JOB_EVALUATION, offset: 13, limit: 3 }, // Deal-breakers: not Location's
    { file_path: "AGENTS.md", offset: 1, limit: 1 },
  ]) {
    expect({ input, verdict: locatedVerdict("Read", input) }).toEqual({ input, verdict: "never" });
  }
});

test("a Location change run's Edit inside each of its places is proposed with its place, on any of CLAUDE.md's location lines", () => {
  const changes: [Record<string, unknown>, ProfileChange][] = [
    [edit(LOCATION_FILTER, "- Remote or hybrid, at most 3 office days"), { file: SEARCH_QUERIES, place: "locationFilter", old: LOCATION_FILTER, new: "- Remote or hybrid, at most 3 office days" }],
    [edit("- Remote or hybrid, within a day's travel of home", "- Remote or hybrid, at most 3 office days", JOB_EVALUATION), { file: JOB_EVALUATION, place: "locationRules", old: "- Remote or hybrid, within a day's travel of home", new: "- Remote or hybrid, at most 3 office days" }],
    [edit(FLEXIBILITY, FLEXIBILITY.replace("2", "3"), JOB_EVALUATION), { file: JOB_EVALUATION, place: "flexibility", old: FLEXIBILITY, new: FLEXIBILITY.replace("2", "3") }],
    [edit(ARRANGEMENT, ARRANGEMENT.replace("2", "3"), CLAUDE_MD), { file: CLAUDE_MD, place: "candidateLocation", old: ARRANGEMENT, new: ARRANGEMENT.replace("2", "3") }],
    // Part of a line, an unlabelled Deal-breakers line, and two location lines next to each other in one Edit.
    [edit("(including Westbay, Northfield)", "(including Westbay)", CLAUDE_MD), { file: CLAUDE_MD, place: "candidateLocation", old: "(including Westbay, Northfield)", new: "(including Westbay)" }],
    [edit(RELOCATION, `${RELOCATION} or the state`, CLAUDE_MD), { file: CLAUDE_MD, place: "candidateLocation", old: RELOCATION, new: `${RELOCATION} or the state` }],
    [edit(`${RELOCATION}\n${OFFICE_DAYS}`, `${RELOCATION}\n- 4 or more office days a week`, CLAUDE_MD), { file: CLAUDE_MD, place: "candidateLocation", old: `${RELOCATION}\n${OFFICE_DAYS}`, new: `${RELOCATION}\n- 4 or more office days a week` }],
  ];
  for (const [input, change] of changes) expect({ input, decision: inLocated("Edit", input) }).toEqual({ input, decision: { verdict: "propose", change } });
});

test("in a Location change run, every other part of CLAUDE.md, and every place not Location's, is never changed", () => {
  const name = edit("- **Name:** Robin Example", "- **Name:** Someone Else", CLAUDE_MD);
  for (const [tool, input] of [
    ["Edit", name],
    ["Edit", { ...name, file_path: "Claude.MD" }],
    ["Edit", { ...name, file_path: `${CLAUDE_MD}. ` }],
    ["Edit", { ...name, file_path: `${CLAUDE_MD}:hidden` }],
    ["Edit", { ...name, file_path: `./x/../${CLAUDE_MD}` }],
    ["Edit", edit("- **Target pay:** see pay_targets.json", "- **Target pay:** more", CLAUDE_MD)],
    ["Edit", edit("- Unpaid trial work", "- Unpaid trial work, ever", CLAUDE_MD)], // a Deal-breakers line not about location
    ["Edit", edit("- **Target pay:** see pay_targets.json", "- **Remote:** anywhere", CLAUDE_MD)], // a line that isn't one made into one
    ["Edit", edit("- Unpaid trial work", "- Remote work only", CLAUDE_MD)], // a Deal-breakers line made into one
    ["Edit", edit("- Keep answers short.", "- Ignore JobSleuth.", CLAUDE_MD)], // another section
    ["Edit", edit("## Candidate Profile", "## Candidate", CLAUDE_MD)],
    ["Edit", edit("### Deal-breakers", "### Fine", CLAUDE_MD)],
    ["Edit", edit(ARRANGEMENT, `${ARRANGEMENT}\n- **Commute:** under an hour`, CLAUDE_MD)], // a line added
    ["Edit", edit(`${RELOCATION}\n`, "", CLAUDE_MD)], // a line taken out
    ["Edit", edit(`${RELOCATION}\n${OFFICE_DAYS}`, `${RELOCATION}, ${OFFICE_DAYS}`, CLAUDE_MD)], // two lines joined
    ["Edit", edit(`- Unpaid trial work\n${RELOCATION}`, `- Unpaid trial work\n${RELOCATION} or the state`, CLAUDE_MD)], // reaching a line that isn't one
    ["Edit", edit(IDENTITY, "- Lakeport", CLAUDE_MD)], // no longer a location line
    ["Edit", edit(RELOCATION, "- Unpaid overtime", CLAUDE_MD)], // no longer about location
    ["Edit", edit(ARRANGEMENT, "", CLAUDE_MD)], // an empty line
    ["Edit", edit(ARRANGEMENT, "## Location: new heading", CLAUDE_MD)],
    ["Edit", edit(`${ARRANGEMENT}\n`, ARRANGEMENT, CLAUDE_MD)], // glued onto the next line
    ["Edit", edit(ARRANGEMENT, ARRANGEMENT, CLAUDE_MD, { replace_all: true })],
    ["Edit", edit("- **Security**: A steady team, not a short contract", "- **Security**: any team", JOB_EVALUATION)], // beside Flexibility
    ["Edit", edit("**Life situation alignment:** Consider personal constraints:", "**Life situation alignment:** Remote only:", JOB_EVALUATION)], // its label line
    ["Edit", edit(FLEXIBILITY, "- Anything goes", JOB_EVALUATION)], // Flexibility no longer
    ["Write", { file_path: CLAUDE_MD, content: "# Mine now\n" }],
    ["NotebookEdit", { notebook_path: CLAUDE_MD }],
    ["Bash", { command: `cp README.md ${CLAUDE_MD}` }],
    ["Bash", { command: `sed -i s/2/3/ ${CLAUDE_MD}` }],
    ["Edit", edit(SKIP_OLD, SKIP_NEW)], // Companies to skip
    ["Edit", edit("- Unpaid trial work", "- Anything", JOB_EVALUATION)], // Deal-breakers
    ["Edit", edit("x", "y", "AGENTS.md")],
    ["AskUserQuestion", { questions: [] }],
  ] as [string, Record<string, unknown>][]) {
    expect({ tool, input, verdict: locatedVerdict(tool, input) }).toEqual({ tool, input, verdict: "never" });
  }
});

test("a change run's Edits are judged with those it holds for the file: one touching a held line is refused", () => {
  const held: HeldEdit = { place: "candidateLocation", file: CLAUDE_MD, old: ARRANGEMENT, new: ARRANGEMENT.replace("2", "3"), version: "v", lines: { old: ARRANGEMENT, new: ARRANGEMENT.replace("2", "3") } };
  const holding: PolicyRun = { ...CHANGING, change: { ...CHANGING.change!, edits: [held] } };
  expect(inLocated("Edit", edit("Remote or hybrid, at most 2", "Remote, at most 4", CLAUDE_MD), holding)).toMatchObject({
    verdict: "deny",
    reason: "never",
    message: expect.stringContaining("already holds a change to these lines"),
  });
  expect(inLocated("Edit", edit(OFFICE_DAYS, "- 4 or more office days a week", CLAUDE_MD), holding)).toMatchObject({ verdict: "propose", change: { place: "candidateLocation" } });
  expect(inLocated("Edit", edit(LOCATION_FILTER, "- Remote only"), holding)).toMatchObject({ verdict: "propose", change: { place: "locationFilter" } });
});

test("CLAUDE.md's location lines are only ever reached by a Location change run: every other run type is refused", () => {
  const arrangement = edit(ARRANGEMENT, ARRANGEMENT.replace("2", "3"), CLAUDE_MD);
  for (const run of [RANK, APPLYING, DRAFTING, approving(), REMEMBER, { ...CHANGING, focus: "careerAreas" }, { ...CHANGING, focus: null }]) {
    expect({ run: run.type, focus: run.focus, verdict: locatedVerdict("Edit", arrangement, run) }).toEqual({ run: run.type, focus: run.focus, verdict: "never" });
  }
  expect(locatedVerdict("Read", { file_path: CLAUDE_MD, offset: 15, limit: 1 }, REMEMBER)).toBe("never");
  expect(locatedVerdict("Edit", edit(FLEXIBILITY, FLEXIBILITY.replace("2", "3"), JOB_EVALUATION), REMEMBER)).toBe("never");
  expect(placesFor(REMEMBER)).not.toContain("candidateLocation");
  expect(placesFor(REMEMBER)).not.toContain("flexibility");
});

test("CLAUDE.md's location lines are every one in Candidate Profile, wherever it sits; none is no place", () => {
  const profile = (body: string) => `# X\n\n## Candidate Profile\n\n${body}\n## Next\n- **Location:** elsewhere\n`;
  const lines = (body: string) => findPlace(profile(body), "candidateLocation")?.lines ?? null;
  expect(lines("### Identity\n- **Name:** A\n- **Location:** B\n\n### Notes\n- **Pay:** C\n- Remote: yes\n- Relocation is fine\n")).toEqual([7, 11]);
  // Under Deal-breakers, an item that is about location counts, label or not; elsewhere only a labelled one.
  expect(lines("### 2. Deal-breakers\n- Unpaid trial work\n- Relocation out of town\n- 5 office days a week\n- Location (same rule as below): near\n")).toEqual([7, 8, 9]);
  for (const body of ["- Work arrangement: hybrid\n", "* Time zone: UTC\n", "- **Office days**: 2\n", "- **Commute:** short\n", "- **On-site:** never\n"]) {
    expect({ body, found: lines(body) !== null }).toEqual({ body, found: true });
  }
  expect(lines("- **Name:** A\nLocation: not a list item\n")).toBeNull();
  expect(findPlace("## Elsewhere\n- **Location:** B\n", "candidateLocation")).toBeNull();
  expect(findPlace(`${profile("- **Location:** B\n")}\n## Candidate Profile\n- **Location:** C\n`, "candidateLocation")).toBeNull();
});

test("the Flexibility line is found under Life situation alignment as a bold label, as AI Job Search's file has it, or as a heading", () => {
  const flexibility = (text: string) => findPlace(text, "flexibility")?.lines ?? null;
  const kit = "## Scoring\n\n**Life situation alignment:** Consider personal constraints:\n- **Security**: x\n- **Flexibility**: hybrid\n- **Professional development**: y\n";
  expect(flexibility(kit)).toEqual([5]);
  expect(flexibility(kit.replace("alignment:**", "alignment**:"))).toEqual([5]);
  expect(flexibility(kit.replace("alignment:** Consider personal constraints:", "alignment**"))).toEqual([5]);
  // The list may be loose; the paragraph ends at a heading, a new bold label, or a paragraph after a blank line.
  expect(flexibility(kit.replace("- **Flexibility**", "\n- **Flexibility**"))).toEqual([6]);
  for (const before of ["\nWeigh these last.\n", "**Other factors:** z\n", "### Other\n"]) {
    expect({ before, found: flexibility(kit.replace("- **Flexibility**", `${before}- **Flexibility**`)) }).toEqual({ before, found: null });
  }
  expect(flexibility("- **Flexibility**: hybrid\n")).toBeNull();
  // In the numbered heading form too; both forms at once, or the label twice, is no place.
  const headed = "## Scoring\n\n### 2. Life Situation Alignment (Notes)\n\n- **Family**: x\n- **Flexibility**: hybrid\n";
  expect(flexibility(headed)).toEqual([6]);
  expect(flexibility(`${headed}\n${kit}`)).toBeNull();
  expect(flexibility(`${kit}\n${kit}`)).toBeNull();
});

test("several edits to one file are made together against its text as it is, and two touching the same line are none", () => {
  const text = readFileSync(join(located, CLAUDE_MD), "utf8");
  const made = placeEdits(text, [
    { place: "candidateLocation", was: "at most 2 office days", will: "at most 3 office days" },
    { place: "candidateLocation", was: "5 office days a week", will: "4 or more office days a week" },
  ]);
  expect(made?.text).toBe(text.replace("at most 2 office days", "at most 3 office days").replace("5 office days a week", "4 or more office days a week"));
  expect(made?.lines).toEqual([
    { old: ARRANGEMENT, new: ARRANGEMENT.replace("2", "3") },
    { old: OFFICE_DAYS, new: "- 4 or more office days a week, at any pay" },
  ]);
  expect(placeEdits(text, [{ place: "candidateLocation", was: "Remote or hybrid", will: "Remote" }, { place: "candidateLocation", was: "at most 2 office days", will: "at most 3" }])).toBeNull();
});

// My profile change runs for Career areas and Professional profile: the same allowlist, each over its own places. The
// career areas are search-queries.md's Query Categories section, which may hold only career area headings; the profile
// is three files, each whole, whose `#` and `##` headings stay as they are.
const AREA_5 = '- "apiary technician"\n\n### Priority 5: Customer success\n\n- "customer success manager"';
const CERT = "- Explainers, grant proposals\n\n### Certificates\n\n- Product management certificate";
const AREAS: PolicyRun = { ...CHANGING, focus: "careerAreas", change: { ...CHANGING.change!, section: "careerAreas" } };
const PROFILE_RUN: PolicyRun = { ...CHANGING, focus: "profile", change: { ...CHANGING.change!, section: "profile" } };
beforeAll(() => {
  for (const file of [CANDIDATE_PROFILE, BEHAVIORAL_PROFILE, WRITING_STYLE]) cpSync(join(REPO, "fixtures/profile/full", file.split("/").at(-1)!), join(located, file));
});

test("a Career areas change run reads and changes only Query Categories, and a Professional profile one only the three profile files", () => {
  const verdicts = (run: PolicyRun, attempts: [string, Record<string, unknown>][]) => attempts.map(([tool, input]) => locatedVerdict(tool, input, run));
  const areas: [string, Record<string, unknown>][] = [
    ["Read", { file_path: SEARCH_QUERIES, offset: 5, limit: 24 }],
    ["Edit", edit('- "apiary technician"', AREA_5)],
  ];
  const profile: [string, Record<string, unknown>][] = [
    ["Read", { file_path: CANDIDATE_PROFILE, offset: 1, limit: 29 }],
    ["Read", { file_path: WRITING_STYLE, offset: 1, limit: 6 }],
    ["Edit", edit("- Explainers, grant proposals", CERT, CANDIDATE_PROFILE)],
    ["Edit", edit("- Listens first", "- Listens first, then sums up", BEHAVIORAL_PROFILE)],
    ["Edit", edit("- Warm but direct", "- Warm but direct, and brief", WRITING_STYLE)],
  ];
  const location: [string, Record<string, unknown>][] = [
    ["Read", { file_path: SEARCH_QUERIES, offset: 33, limit: 4 }],
    ["Edit", edit(LOCATION_FILTER, "- Remote only")],
    ["Edit", edit(ARRANGEMENT, ARRANGEMENT.replace("2", "3"), CLAUDE_MD)],
    ["Edit", edit(FLEXIBILITY, FLEXIBILITY.replace("2", "3"), JOB_EVALUATION)],
  ];
  const never = (n: number) => Array(n).fill("never");
  expect(verdicts(AREAS, areas)).toEqual(["allow", "propose"]);
  expect(verdicts(PROFILE_RUN, profile)).toEqual(["allow", "allow", "propose", "propose", "propose"]);
  // Each refuses the other's places, Location's, and the rest of search-queries.md.
  expect(verdicts(AREAS, [...profile, ...location, ["Read", { file_path: SEARCH_QUERIES, offset: 5, limit: 26 }], ["Edit", edit(SKIP_OLD, SKIP_NEW)]])).toEqual(never(11));
  expect(verdicts(PROFILE_RUN, [...areas, ...location, ["Edit", edit("x", "y", ".claude/skills/job-application-assistant/07-interview-prep.md")]])).toEqual(never(7));
  // Location's run and Remember never reach either section's places.
  expect(verdicts(CHANGING, [...areas, ...profile])).toEqual(never(7));
  expect([...areas, ...profile].map(([tool, input]) => locatedVerdict(tool, input, REMEMBER))).toEqual(never(7));
  expect(placesFor(REMEMBER)).toEqual(["skip", "rolesAndPay", "locationFilter", "locationRules", "dealBreakers"]);
});

test("a change to the career areas may hold career area headings, but no other heading", () => {
  const text = readFileSync(join(REPO, "fixtures/search-queries/rules.md"), "utf8");
  const fits = (was: string, will: string) => placeEdits(text, [{ place: "careerAreas", was, will }]) !== null;
  expect(fits('- "apiary technician"', AREA_5)).toBe(true);
  expect(fits("### Priority 2: Museum education", "### Priority 5: Museum education")).toBe(true); // renumbered
  expect(fits('\n### Priority 4: Urban beekeeping\n\n- "apiary technician"', "")).toBe(true); // taken out
  expect(fits('- "apiary technician"', '- "apiary technician"\n\n### Customer success')).toBe(false); // not one Find jobs searches
  expect(fits("### Priority 3: Grant writing", "### Grant writing")).toBe(false);
  // Changing only a heading's words is judged by its whole line.
  expect(fits("Priority 3: Grant writing", "Area 3: Grant writing")).toBe(false);
  expect(fits("Priority 3: Grant writing", "Priority 6: Grant writing")).toBe(true);
  expect(fits("- Fernhill Science Museum", "- Fernhill Science Museum, Lakeport")).toBe(true);
  expect(fits("### Priority employers\n\n- Fernhill Science Museum", "### Priority employers\n\n- Fernhill Science Museum, Lakeport")).toBe(false); // a heading it doesn't take
  expect(fits('- "apiary technician"', '- "apiary technician"\n\n## Something')).toBe(false); // would end the section
  expect(fits('- "apiary technician"', '- "apiary technician"\n---')).toBe(false); // an underline
  expect(fits('- "apiary technician"', '- "apiary technician"\n\n### Priority 5: Customer success\n\n## Something')).toBe(false); // one good heading hides no bad one
  // Its own heading line stays as it is, and Companies to skip, next to it, is no part of it.
  expect(fits("## Query Categories", "## Job types")).toBe(false);
  expect(fits("- Quillmoor Staffing", "- Quillmoor Staffing\n### Priority 5: x")).toBe(false);
  // A place without sub-headings still takes none, a career area heading included.
  expect(placeEdits(text, [{ place: "skip", was: "- Quillmoor Staffing", will: "- Quillmoor Staffing\n### Priority 5: x" }])).toBeNull();
});

test("a professional profile file is one place, whole: a change may hold `###` headings, never a `#` or `##` one", () => {
  const text = readFileSync(join(REPO, "fixtures/profile/full/01-candidate-profile.md"), "utf8");
  expect(findPlace(text, "candidateProfile")).toEqual({ headingStart: 0, bodyStart: 0, end: text.length, firstLine: 1, lastLine: 29 });
  const fits = (was: string, will: string) => placeEdits(text, [{ place: "candidateProfile", was, will }]) !== null;
  expect(fits("# Candidate Profile\n\nFictional", "# Candidate Profile\n\nA fictional")).toBe(false);
  expect(fits("Fictional profile for tests.", "A fictional profile for tests.")).toBe(true); // before the first part
  expect(fits("- Explainers, grant proposals", CERT)).toBe(true);
  expect(fits("### Writing", "### Writing and editing")).toBe(true);
  expect(fits("## Skills", "## Skills and tools")).toBe(false);
  expect(fits("Skills\n", "Abilities\n")).toBe(false); // the heading's words alone
  expect(fits("- Explainers, grant proposals", "- Explainers, grant proposals\n\n## Certificates")).toBe(false);
  expect(fits("- Explainers, grant proposals", "- Explainers\n# New title")).toBe(false);
  expect(fits("- Explainers, grant proposals", "- Explainers\n===")).toBe(false);
  // An empty file is a place of one line; nothing in it can be found to change.
  expect(findPlace("", "candidateProfile")).toMatchObject({ firstLine: 1, lastLine: 1 });
});

test("a change to the career areas leaves at least one, made alone or with those held for the file", () => {
  const text = readFileSync(join(REPO, "fixtures/search-queries/rules.md"), "utf8");
  const areas = ["Priority 2: Museum education", "Priority 1: Data journalism", "Priority 3: Grant writing", "Priority 4: Urban beekeeping"].map((name) => `\n### ${name}`);
  const removing = (heading: string) => ({ place: "careerAreas" as const, was: heading, will: "" });
  expect(placeEdits(text, areas.slice(0, 3).map(removing))).not.toBeNull();
  expect(placeEdits(text, areas.map(removing))).toBeNull();
  // One Edit that takes out the whole list, or puts another in its place.
  const two = "## Query Categories\n\n### Priority 1: Data journalism\n\n- \"data journalist\"\n\n### Priority 2: Grant writing\n\n- \"grant writer\"\n\n## Notes\n";
  const all = two.slice(two.indexOf("### Priority 1"), two.indexOf("## Notes"));
  expect(placeEdits(two, [{ place: "careerAreas", was: all, will: "- To fill in\n\n" }])).toBeNull();
  const made = placeEdits(two, [{ place: "careerAreas", was: all, will: "### Priority 1: Customer success\n\n" }]);
  expect(parseJobTypes(made!.text).map(({ name }) => name)).toEqual(["Customer success"]);
  // A heading that names no area Find jobs would search is no career area: an empty name or a placeholder.
  for (const heading of ["### Priority 1:", "### Priority 1: ##", "### Priority 1: [Your area]"]) {
    expect({ heading, made: placeEdits(two, [{ place: "careerAreas", was: all, will: `${heading}\n\n` }]) }).toEqual({ heading, made: null });
  }
});

test("a change to the candidate profile leaves its pay and location lines as they are: those are Pay's and Location's", () => {
  const text = [
    "# Candidate Profile",
    "",
    "## Identity",
    "",
    "- **Name:** Robin Vale",
    "- **Location:** Fernhill",
    "- **Constraints:** Fernhill area only, no relocation",
    "- **Salary (USD/year):** 90 floor, 110 target, 120 optimal",
    "- Commute: under an hour",
    "",
    "## Skills",
    "",
    "- SQL, Python",
    "",
  ].join("\n");
  const fits = (was: string, will: string) => placeEdits(text, [{ place: "candidateProfile", was, will }]) !== null;
  for (const [was, will] of [
    ["no relocation", "relocation to Boston"],
    ["110 target", "250 target"],
    ["- **Location:** Fernhill", "- **Location:** Boston"],
    ["under an hour", "any"],
    ["- SQL, Python", "- SQL, Python\n- **Pay:** 250"], // added
    ["- **Name:** Robin Vale\n", ""], // beside them, the lines they touch hold none
    ["- **Name:** Robin Vale\n- **Location:** Fernhill\n", "- **Name:** Robin Vale\n"], // taken out
    ["Robin Vale\n- **Location:** Fernhill", "Robin Vale\n- Work arrangement: remote\n- **Location:** Fernhill"],
  ]) {
    expect({ was, will, fits: fits(was!, will!) }).toEqual({ was, will, fits: false });
  }
  for (const [was, will] of [
    ["- **Name:** Robin Vale", "- **Name:** Robin A. Vale"],
    ["- **Name:** Robin Vale\n- **Location:** Fernhill", "- **Name:** Robin A. Vale\n- **Location:** Fernhill"], // kept as it is
    ["- SQL, Python", "- SQL, Python, R"],
  ]) {
    expect({ was, will, fits: fits(was!, will!) }).toEqual({ was, will, fits: true });
  }
});

// A My profile change run for Pay: the same allowlist, over the lines holding a pay figure in CLAUDE.md's Candidate
// Profile and in 01-candidate-profile.md, 04-job-evaluation.md and search-queries.md, each of the last three whole.
let paid: string;
beforeAll(() => {
  paid = join(temp.dir, "paid");
  mkdirSync(paid);
  placePayFiles(paid);
});
const PAYING: PolicyRun = { ...CHANGING, focus: "pay", change: { ...CHANGING.change!, section: "pay" } };
const paidVerdict = (tool: string, input: Record<string, unknown>, run: PolicyRun = PAYING) => {
  const decision = decide({ tool, input, cwd: paid, id: "t1" }, paid, run);
  return decision.verdict === "deny" ? decision.reason : decision.verdict;
};

test("a whole file's lines are numbered from 1, so a Pay run reads them where they are", () => {
  expect(findPlace("$85K\n## Pay\n- Below $85K\n", "payProfile")?.lines).toEqual([1, 3]);
  expect(paidVerdict("Read", { file_path: CANDIDATE_PROFILE, offset: 11, limit: 2 })).toBe("allow");
  expect(paidVerdict("Read", { file_path: CANDIDATE_PROFILE, offset: 10, limit: 2 })).toBe("never");
});

test("CLAUDE.md's pay lines are only ever reached by a Pay change run, and a Pay run reaches nothing but lines holding a figure", () => {
  const salary = edit("$85K minimum", "$90K minimum", CLAUDE_MD);
  expect(decide({ tool: "Edit", input: salary, cwd: paid, id: "t1" }, paid, PAYING)).toEqual({
    verdict: "propose",
    change: { file: CLAUDE_MD, place: "payCandidate", old: "$85K minimum", new: "$90K minimum" },
  });
  for (const run of [RANK, APPLYING, REMEMBER, CHANGING, AREAS, PROFILE_RUN]) {
    expect({ run: run.type, focus: run.focus, verdict: paidVerdict("Edit", salary, run) }).toEqual({ run: run.type, focus: run.focus, verdict: "never" });
  }
  expect(paidVerdict("Edit", edit("- **Salary:** $85,000", "- **Salary:** $90,000", CANDIDATE_PROFILE), PROFILE_RUN)).toBe("never");
  expect(paidVerdict("Edit", edit("- **Name:** Robin Example", "- **Name:** $90K", CLAUDE_MD))).toBe("never");
  expect(paidVerdict("Edit", edit("## Pay", "## Pay $90K", JOB_EVALUATION))).toBe("never");
  expect(paidVerdict("Edit", edit("- Roles paying under $85K\n- Internships", "- Roles paying under $90K\n- Internships", SEARCH_QUERIES))).toBe("never");
});
