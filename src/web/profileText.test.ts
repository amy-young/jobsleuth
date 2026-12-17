import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Profile } from "../shared/profile";
import { readProfile } from "../server/profile";
import { placeProfile, tempDir } from "../server/runTestHelpers";
import { cardSummary, type CardKey, problemText } from "./profileText";
import { fixture } from "./testHelpers";

const targets = fixture("demo-snapshot.json").targets;
let temp: ReturnType<typeof tempDir>;
const read = (name: string, documents: [string, string][] = []) => {
  const folder = join(temp.dir, name);
  mkdirSync(folder);
  placeProfile(name, folder);
  for (const [file, day] of documents) {
    mkdirSync(join(folder, "documents", file, ".."), { recursive: true });
    writeFileSync(join(folder, "documents", file), "fictional");
    utimesSync(join(folder, "documents", file), new Date(day), new Date(day));
  }
  return readProfile(folder);
};
let full: Profile;
let blank: Profile;
beforeAll(() => {
  temp = tempDir();
  full = read("full", [
    ["resume.pdf", "2026-11-09T12:00:00"],
    ["linkedin/profile.pdf", "2026-11-12T12:00:00"],
    ["projects/plan.md", "2026-10-01T12:00:00"],
  ]);
  blank = read("blank");
});
afterAll(() => temp.remove());

test("a full folder's cards: pay in the snapshot's currency, and the files' own lines", () => {
  const said = (key: CardKey) => cardSummary(key, full, targets);
  expect(said("pay")).toEqual({ problem: null, template: false, big: "$105K", lines: ["Target base salary, a year"], muted: "Minimum $85K · Ideal $125K" });
  expect(said("location")).toEqual({
    problem: null,
    template: false,
    big: null,
    lines: ["Fully remote, anywhere in the country (fits)", "Hybrid in Fernhill, up to 2 office days a week (depends on pay)"],
    muted: "and 4 more",
  });
  expect(said("careerAreas")).toEqual({ problem: null, template: false, big: "3 career areas", lines: ["Data journalism", "Museum education"], muted: "and 1 more" });
  expect(said("exclusions")).toEqual({ problem: null, template: false, big: "2 companies", lines: ["Quillmoor Staffing: staffing agency"], muted: "1 role or pay rule" });
  expect(said("profile")).toMatchObject({ problem: null, lines: ["Identity, Headlines, Career History, Skills, Work Style, Voice"] });
  expect(said("skills")).toMatchObject({ problem: null, lines: ["Data, Writing"] });
  expect(said("sources")).toEqual({
    problem: null,
    template: false,
    big: "3 files",
    lines: ["linkedin/profile.pdf · changed Nov 12, 2026", "resume.pdf · changed Nov 9, 2026"],
    muted: null,
  });
});

test("a blank folder's cards say what's missing and what still holds template text", () => {
  const said = (key: CardKey) => cardSummary(key, blank, targets);
  expect(said("pay").problem).toBe("pay_targets.json isn't in your job-search folder.");
  for (const key of ["location", "careerAreas", "profile", "skills"] as const) expect([key, said(key).template]).toEqual([key, true]);
  expect(said("careerAreas")).toMatchObject({ big: "0 career areas", lines: [] });
  expect(said("exclusions")).toMatchObject({ template: false, big: "0 companies", lines: [], muted: "No role or pay rules" });
  expect(said("sources").problem).toBe("documents/ isn't in your job-search folder.");
});

test("one card's problem leaves the others as they were", () => {
  const broken: Profile = { ...full, location: { ...full.location, problem: "noSection", lines: [] } };
  expect(cardSummary("location", broken, targets).problem).toBe(".claude/skills/job-scraper/search-queries.md has no Location Filter section (or has it more than once).");
  expect(cardSummary("careerAreas", broken, targets)).toEqual(cardSummary("careerAreas", full, targets));
});

test("each problem names the file it is about, in words of its own", () => {
  const problems = ["missing", "notReadable", "tooLarge", "noSection", "notPay"] as const;
  const said = problems.map((problem) => problemText(problem, "some-file.md", "Location Filter"));
  for (const text of said) expect(text).toContain("some-file.md");
  expect(new Set(said).size).toBe(problems.length);
});

test("a profile without a Skills part says so on the Skills card", () => {
  const none: Profile = { ...full, profile: full.profile.map((file) => ({ ...file, parts: file.parts.filter(({ heading }) => heading !== "Skills") })) };
  expect(cardSummary("skills", none, targets).lines).toEqual(["Your profile has no Skills section."]);
  // When a profile file can't be read, the Skills card says why, as the profile's card does.
  const missing: Profile = { ...none, profile: none.profile.map((file, i) => (i === 0 ? { ...file, problem: "missing", parts: [] } : file)) };
  expect(cardSummary("skills", missing, targets).problem).toBe(".claude/skills/job-application-assistant/01-candidate-profile.md isn't in your job-search folder.");
  expect(cardSummary("profile", missing, targets).problem).toBe(cardSummary("skills", missing, targets).problem);
});
