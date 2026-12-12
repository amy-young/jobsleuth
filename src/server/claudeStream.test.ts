import { expect, test } from "bun:test";
import { claudeReader, wanted } from "./claudeStream";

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
  expect(refused("Bash", { command: "x".repeat(999) })![0]!.length).toBe(300);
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
