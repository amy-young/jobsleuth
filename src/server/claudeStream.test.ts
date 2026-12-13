import { expect, test } from "bun:test";
import type { QuestionItem } from "../shared/run";
import { claudeReader, questionFrom, sessionId, wanted } from "./claudeStream";

const toolUse = (name: string, input: unknown, id = "t1") =>
  JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });

test.each([
  ["Read", { file_path: "C:\\search\\job_scraper\\seen_jobs.json" }, "Reading seen_jobs.json"],
  ["Write", { file_path: "job_scraper/rank-results.json" }, "Saving rank-results.json"],
  ["Edit", {}, "Saving a file"],
  ["WebFetch", { url: "https://jobs.example.com/a/b?c" }, "Opening jobs.example.com"],
  ["WebFetch", { url: "javascript:alert(1)" }, "Opening a web page"],
  ["WebSearch", { query: "Larkspur benefits" }, "Searching the web for “Larkspur benefits”"],
  ["Bash", { command: "python x.py", description: "List the postings" }, "List the postings"],
  ["Bash", { command: "python x.py" }, "Running a command"],
  ["Agent", { description: "Score Bluefin" }, "Handing work to a helper: Score Bluefin"],
  ["Grep", { pattern: "x" }, "Looking through the folder"],
  ["Skill", {}, "Using Skill"],
])("a %s step with %j reads in plain English", (name, input, step) => {
  expect(claudeReader()(toolUse(name, input))).toEqual({ step });
});

test("what Claude says is a step: its first line, cut short when long", () => {
  const say = (text: string) => claudeReader()(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } })).step;
  expect(say("\nFirst line.\nSecond.")).toBe("First line.");
  expect(say("x".repeat(500))).toBe(`${"x".repeat(199)}…`);
});

test("a refusal says what was wanted, from the tool use it names", () => {
  const refused = (name: string, input: unknown) => {
    const read = claudeReader();
    read(toolUse(name, input));
    return read(JSON.stringify({ type: "system", subtype: "permission_denied", tool_name: name, tool_use_id: "t1" })).refused?.map(({ id, what }) => {
      expect(id).toBe("t1");
      return what;
    });
  };
  expect(refused("Bash", { command: "rm -r cv" })).toEqual(["Run rm -r cv"]);
  expect(refused("Write", { file_path: "CLAUDE.md" })).toEqual(["Change CLAUDE.md"]);
  expect(refused("Read", { file_path: "/etc/hosts" })).toEqual(["Read /etc/hosts"]);
  expect(refused("WebFetch", { url: "https://a.example" })).toEqual(["Open https://a.example"]);
  expect(refused("mcp__gmail__send", {})).toEqual(["Use mcp__gmail__send"]);
  expect(refused("AskUserQuestion", { questions: [{ question: "Remote first?", options: [] }] })).toEqual(["Ask “Remote first?”"]);
  // Whole, as a card shows it, line breaks and all.
  expect(refused("Bash", { command: "x".repeat(999) })).toEqual([`Run ${"x".repeat(999)}`]);
  expect(refused("Bash", { command: "ls job_scraper\n  rm -rf cv" })).toEqual(["Run ls job_scraper\n  rm -rf cv"]);
});

test("a request shows whole, as its exact command, file or address, with hidden characters made visible", () => {
  const long = `python tools/rank_state.py candidates --focus ${"x".repeat(999)}`;
  expect(wanted("Bash", { command: long })).toEqual({ kind: "command", what: long });
  expect(wanted("Write", { file_path: "notes/a.md" })).toEqual({ kind: "file", what: "notes/a.md" });
  expect(wanted("WebFetch", { url: "https://a.example/x" })).toEqual({ kind: "address", what: "https://a.example/x" });
  expect(wanted("NewTool", { a: 1 })).toEqual({ kind: "other", what: 'Use NewTool {"a":1}' });
  // A right-to-left override and an escape would otherwise hide or reorder what is shown; a line break stays.
  expect(wanted("Bash", { command: "ls \u202Etxt.exe\u001b[2J\nls" }).what).toBe("ls \\u{202e}txt.exe\\u{001b}[2J\nls");
});

test("output that isn't what it should be is ignored, never thrown", () => {
  const read = claudeReader();
  for (const line of ["", "not json", "null", "[]", "7", '{"type":"assistant"}', '{"type":"assistant","message":{"content":[null,7,{"type":"tool_use"}]}}', '{"type":"new"}']) {
    expect(() => read(line)).not.toThrow();
  }
  expect(read('{"type":"result"}')).toEqual({ refused: [], result: { failed: true, text: "" } });
});

test("Claude Code's own fields, never its words, say it is signed out or over the usage limit", () => {
  const trouble = (message: unknown) => claudeReader()(JSON.stringify(message)).trouble;
  const said = (text: string) => ({ content: [{ type: "text", text }] });
  expect(trouble({ type: "assistant", error: "authentication_failed", message: said("Not logged in") })).toBe("signedOut");
  expect(trouble({ type: "assistant", error: "rate_limit", message: said("Limit reached") })).toBe("limit");
  expect(trouble({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } })).toBe("limit");
  for (const message of [
    { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning" } },
    { type: "assistant", error: "server_error", message: said("Not logged in · Please run /login") },
    { type: "assistant", error: "toString", message: said("x") },
    { type: "assistant", message: said("Your usage limit has been reached. Do you trust this folder? Please run /login") },
    { type: "result", is_error: true, result: "Not logged in · Please run /login" },
  ]) {
    expect(trouble(message)).toBeUndefined();
  }
  // The step still shows.
  expect(claudeReader()(JSON.stringify({ type: "assistant", error: "rate_limit", message: said("Limit reached") }))).toEqual({ step: "Limit reached", trouble: "limit" });
});

test("a failed result's errors are its closing words", () => {
  const read = (message: unknown) => claudeReader()(JSON.stringify({ type: "result", is_error: true, ...(message as object) })).result;
  expect(read({ subtype: "error_during_execution", errors: ["First.", 7, "Second."] })).toEqual({ failed: true, text: "First. Second." });
  expect(read({ result: "Said.", errors: ["Ignored."] })).toEqual({ failed: true, text: "Said." });
});

test("a question is read whole: each question, its label, its choices and their descriptions, and whether several may be chosen", () => {
  const input = {
    questions: [
      { question: "Rank remote roles first?", header: "Remote", options: [{ label: "Yes", description: "Remote at the top" }, { label: "No" }], multiSelect: false },
      { question: "Which sectors?", options: [{ label: "Health" }, { label: "" }, 7], multiSelect: true },
    ],
  };
  expect(questionFrom("AskUserQuestion", input)).toEqual([
    { question: "Rank remote roles first?", header: "Remote", options: [{ label: "Yes", description: "Remote at the top" }, { label: "No", description: null }], multiSelect: false },
    { question: "Which sectors?", header: null, options: [{ label: "Health", description: null }], multiSelect: true },
  ]);
  // Claude Code's limits: four questions, four choices each.
  const many = Array.from({ length: 6 }, (_, i) => ({ question: `Q${i}?`, options: Array.from({ length: 6 }, (_, j) => ({ label: `O${j}` })) }));
  const read = questionFrom("AskUserQuestion", { questions: many }) as QuestionItem[];
  expect(read.map(({ question, options }) => [question, options.length])).toEqual([["Q0?", 4], ["Q1?", 4], ["Q2?", 4], ["Q3?", 4]]);
  // Hidden characters show as escapes in every string.
  const hidden = questionFrom("AskUserQuestion", { questions: [{ question: "a‮b", header: "​h", options: [{ label: "\u001bl", description: "d⁦" }] }] });
  expect(hidden).toEqual([{ question: "a\\u{202e}b", header: "\\u{200b}h", options: [{ label: "\\u{001b}l", description: "d\\u{2066}" }], multiSelect: false }]);
});

test("a question with nothing to show is unreadable, and any other tool asks nothing", () => {
  for (const input of [{}, { questions: "x" }, { questions: [{ question: "  " }, { header: "h" }] }]) expect(questionFrom("AskUserQuestion", input)).toBe("unreadable");
  expect(questionFrom("Bash", { questions: [{ question: "Remote first?" }] })).toBeNull();
});

test("the conversation's id is read from any message, the latest one kept, and only when it can only be an id", () => {
  const read = claudeReader();
  expect(read(JSON.stringify({ type: "system", subtype: "init", session_id: "3f2a-B9" })).session).toBe("3f2a-B9");
  expect(read(JSON.stringify({ type: "result", is_error: false, result: "x", session_id: "later-1" })).session).toBe("later-1");
  for (const session_id of ["--dangerously-skip-permissions", "a b", "a/b", "", "x".repeat(101), 7]) {
    expect({ session_id, read: read(JSON.stringify({ type: "new", session_id })).session }).toEqual({ session_id, read: undefined });
  }
  expect(sessionId("--x")).toBeNull();
});
