import { afterEach, beforeEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { jsonLines, tempDir } from "./runTestHelpers";

let temp: ReturnType<typeof tempDir>;
let log: string;

beforeEach(() => {
  temp = tempDir();
  log = join(temp.dir, "log.jsonl");
});
afterEach(() => temp.remove());

test("while a log is written, the read leaves out a line not finished yet", () => {
  writeFileSync(log, '{"event":"start"}\n{"event":"en');
  expect(jsonLines(log, { writing: true })).toEqual([{ event: "start" }]);
  // Text without its newline is unfinished even when it happens to parse.
  writeFileSync(log, '{"a":1}\n{"a":2}');
  expect(jsonLines(log, { writing: true })).toEqual([{ a: 1 }]);
  // Only half a first line, or a file just created, is nothing yet.
  writeFileSync(log, '{"ev');
  expect(jsonLines(log, { writing: true })).toEqual([]);
  writeFileSync(log, "");
  expect(jsonLines(log, { writing: true })).toEqual([]);
});

test("a finished line that isn't JSON still fails, and once written every line must parse", () => {
  writeFileSync(log, '{"event":"start"}\nnot json\n');
  expect(() => jsonLines(log, { writing: true })).toThrow();
  expect(() => jsonLines(log)).toThrow();
  writeFileSync(log, '{"event":"start"}\n{"event":"en');
  expect(() => jsonLines(log)).toThrow();
});

test("there are no lines before the log exists", () => {
  expect(jsonLines(log)).toEqual([]);
  expect(jsonLines(log, { writing: true })).toEqual([]);
});
