import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PAY_TARGETS, payProblem } from "../shared/profile";
import { BACKUPS } from "./folderWrites";
import { NOT_LAID_OUT, payText, savePay } from "./paySave";
import { readProfile } from "./profile";
import { placeProfile, setEnv, tempDir } from "./runTestHelpers";

// Saving pay on a temporary copy of the pretend profile: the one pay rule, and only the three numbers changing.

let temp: ReturnType<typeof tempDir>;
let folder: string;
let restoreEnv: () => void;
beforeEach(() => {
  temp = tempDir();
  folder = join(temp.dir, "job-search");
  mkdirSync(folder);
  placeProfile("full", folder);
  restoreEnv = setEnv({ DATA_DIR: join(temp.dir, "data") });
});
afterEach(() => {
  restoreEnv();
  temp.remove();
});

const file = () => readFileSync(join(folder, PAY_TARGETS), "utf8");
const version = () => readProfile(folder).pay.version!;
const save = (floor: string, target: string, optimum: string) => savePay(folder, { floor, target, optimum, version: version() });
const WHOLE = "Use whole thousands, such as 90.";
const ORDER = "Minimum, target and ideal need to go from lowest to highest.";

test("pay is whole thousands above 0, going from lowest to highest, or nothing is saved and it says why", () => {
  const was = file();
  for (const bad of ["0", "-1", "90.5", "abc", "", " 90", "10000", "1e2", "0x5a"]) {
    expect({ bad, said: save(bad, "110", "130") }).toEqual({ bad, said: { problem: WHOLE } });
    expect({ bad, said: save("90", "110", bad) }).toEqual({ bad, said: { problem: WHOLE } });
  }
  expect(save("120", "110", "130")).toEqual({ problem: ORDER });
  expect(save("90", "140", "130")).toEqual({ problem: ORDER });
  expect(file()).toBe(was);
  expect(existsSync(join(temp.dir, "data", BACKUPS))).toBe(false);
});

test("equal figures are good pay, saved as floor, target and optimum", () => {
  expect(save("100", "100", "100")).toEqual({ written: true });
  expect(JSON.parse(file())).toEqual({ floor: 100, target: 100, optimum: 100 });
  expect(readProfile(folder).pay).toMatchObject({ problem: null, floor: 100, target: 100, optimum: 100 });
  expect(save("9999", "9999", "9999")).toEqual({ written: true });
});

test("the reader and the save hold pay to the same rule", () => {
  expect(payProblem([90, 110, 130])).toBeNull();
  expect(payProblem(["90", "110", "130"])).toBeNull();
  expect(payProblem([0, 1, 2])).toBe(WHOLE);
  expect(payProblem([90.5, 110, 130])).toBe(WHOLE);
  expect(payProblem([10_000, 10_000, 10_000])).toBe(WHOLE);
  expect(payProblem([120, 110, 130])).toBe(ORDER);
});

test("only the three numbers change: other keys, nested ones, spacing, Windows line endings and no final newline stay", () => {
  const before = '{\r\n  "currency": "USD",\r\n  "floor": 85,\r\n  "detail": { "floor": 1, "text": "\\"target\\": 7" },\r\n  "target" :105,\r\n  "optimum":\t125.0,\r\n  "list": [{ "optimum": 3 }]\r\n}';
  writeFileSync(join(folder, PAY_TARGETS), before);
  expect(save("90", "110", "130")).toEqual({ written: true });
  expect(file()).toBe(before.replace('"floor": 85', '"floor": 90').replace('"target" :105', '"target" :110').replace("\t125.0", "\t130"));
});

test("a file JobSleuth can't change safely is left as it is", () => {
  for (const text of ['{"floor":85,"floor":86,"target":105,"optimum":125}', '{"floor":"85","target":105,"optimum":125}', '{"target":105,"optimum":125}', "[85,105,125]", "{ not json"]) {
    expect(payText(text, { floor: 90, target: 110, optimum: 130 })).toEqual({ problem: NOT_LAID_OUT });
  }
  // As a save: the duplicate key reads as pay (the last one wins), but isn't changed.
  writeFileSync(join(folder, PAY_TARGETS), '{"floor":85,"floor":86,"target":105,"optimum":125}');
  expect(save("90", "110", "130")).toEqual({ problem: NOT_LAID_OUT });
  expect(file()).toBe('{"floor":85,"floor":86,"target":105,"optimum":125}');
});
