import { afterEach, beforeEach, expect, test } from "bun:test";
import { join } from "node:path";
import { eachLine, endKeeper, PIPE, startKeeper } from "./keeper";
import { allEnd, pidsIn, tempDir } from "./runTestHelpers";

// A keeper running two programs as a pipe, from argument lists and without a shell, as the posting reader runs AI Job
// Search's `cli detail ... | python tools/posting_guard.py ...`. Each program here is Bun with a line of code.

let temp: ReturnType<typeof tempDir>;
beforeEach(() => (temp = tempDir()));
afterEach(() => temp.remove());

const bun = (code: string) => [process.execPath, "-e", code];
const output = async (keeper: ReturnType<typeof startKeeper>) => {
  const lines: string[] = [];
  await Promise.all([eachLine(keeper.stdout, (line) => lines.push(line.replace(/\r$/, ""))), keeper.exited]);
  return lines;
};

test("the first program's output is the second one's input, both start in the folder, and the keeper ends once both have", async () => {
  const keeper = startKeeper(
    temp.dir,
    [...bun("console.log('posting text'); console.log(process.cwd())"), PIPE, ...bun("const text = await Bun.stdin.text(); console.log(text.toUpperCase().trim())")],
    "",
    process.env,
  );
  expect(await output(keeper)).toEqual(["POSTING TEXT", temp.dir.toUpperCase()]);
  expect(await keeper.exited).toBe(0);
});

test("the keeper ends with the last program's exit code", async () => {
  const keeper = startKeeper(temp.dir, [...bun("console.log('a | b; c')"), PIPE, ...bun("process.stdout.write(await Bun.stdin.text()); process.exit(3)")], "", process.env);
  expect(await output(keeper)).toEqual(["a | b; c"]);
  expect(await keeper.exited).toBe(3);
});

test("ending the keeper ends both programs", async () => {
  const pids = (name: string) => join(temp.dir, `${name}.json`);
  const hang = (name: string) => bun(`await Bun.write(${JSON.stringify(pids(name))}, JSON.stringify([process.pid])); await Bun.stdin.text(); await Bun.sleep(60000)`);
  const keeper = startKeeper(temp.dir, [...hang("first"), PIPE, ...hang("second")], "", process.env);
  const started = [...(await pidsIn(pids("first"))), ...(await pidsIn(pids("second")))];
  endKeeper(keeper);
  await allEnd(started);
  await keeper.exited;
}, 30_000);
