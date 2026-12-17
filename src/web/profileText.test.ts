import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Profile } from "../shared/profile";
import { readProfile } from "../server/profile";
import { placeProfile, tempDir } from "../server/runTestHelpers";
import { CHIP_WORDS, cardSummary, changedText, PROFILE_CARDS, problemText, TEMPLATE_NOTE, USED_FOR_WORDS } from "./profileText";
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

test("the cards come in the reference's order, each saying what it affects", () => {
  expect(PROFILE_CARDS.map(({ title, affects }) => `${title}: ${affects}`)).toEqual([
    "Pay: pay labels, Top matches and scores",
    "Location and work style: searches and scores",
    "Career areas: searches",
    "Search exclusions: searches and scores",
    "Professional profile: scores and applications",
    "Skills: scores and applications",
    "Resume and sources: what Claude knows about you",
  ]);
});

test("a full folder's cards: pay in the snapshot's currency, and the files' own lines", () => {
  const said = (key: (typeof PROFILE_CARDS)[number]["key"]) => cardSummary(key, full, targets);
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
  const said = (key: (typeof PROFILE_CARDS)[number]["key"]) => cardSummary(key, blank, targets);
  expect(said("pay").problem).toBe("pay_targets.json isn't in your job-search folder.");
  for (const key of ["location", "careerAreas", "profile", "skills"] as const) expect([key, said(key).template]).toEqual([key, true]);
  expect(said("careerAreas")).toMatchObject({ big: "0 career areas", lines: [] });
  expect(said("exclusions")).toMatchObject({ template: false, big: "0 companies", lines: [], muted: "No role or pay rules" });
  expect(said("sources").problem).toBe("documents/ isn't in your job-search folder.");
  expect(TEMPLATE_NOTE).toBe("Still holds setup's template text, such as [YOUR_CITY]. Run setup to fill it in.");
});

test("one card's problem leaves the others as they were", () => {
  const broken: Profile = { ...full, location: { ...full.location, problem: "noSection", lines: [] } };
  expect(cardSummary("location", broken, targets).problem).toBe(".claude/skills/job-scraper/search-queries.md has no Location Filter section (or has it more than once).");
  expect(cardSummary("careerAreas", broken, targets)).toEqual(cardSummary("careerAreas", full, targets));
});

test("each problem in plain words", () => {
  expect(problemText("missing", "pay_targets.json")).toBe("pay_targets.json isn't in your job-search folder.");
  expect(problemText("notReadable", "a.md")).toBe("JobSleuth couldn't read a.md as a regular file in your job-search folder.");
  expect(problemText("tooLarge", "a.md")).toBe("a.md is larger than JobSleuth reads (256 KB).");
  expect(problemText("noSection", "a.md", "Companies to skip")).toBe("a.md has no Companies to skip section (or has it more than once).");
  expect(problemText("notPay", "pay_targets.json")).toBe("pay_targets.json doesn't hold whole-thousand floor, target and optimum going from lowest to highest.");
});

test("chips, used-for words and document dates", () => {
  expect(CHIP_WORDS).toEqual({ fits: { text: "Fits", tone: "good" }, depends: { text: "Depends", tone: "plain" }, ruledOut: { text: "Ruled out", tone: "warn" } });
  expect(USED_FOR_WORDS).toEqual({ scoresAndApplications: "Used for scores and applications", applicationsOnly: "Used for applications only" });
  expect(changedText("2026-11-09T12:00:00")).toBe("changed Nov 9, 2026");
});

test("a profile without a Skills part says so on the Skills card", () => {
  const none: Profile = { ...full, profile: full.profile.map((file) => ({ ...file, parts: file.parts.filter(({ heading }) => heading !== "Skills") })) };
  expect(cardSummary("skills", none, targets).lines).toEqual(["Your profile has no Skills section."]);
  // When a profile file can't be read, the Skills card says why, as the profile's card does.
  const missing: Profile = { ...none, profile: none.profile.map((file, i) => (i === 0 ? { ...file, problem: "missing", parts: [] } : file)) };
  expect(cardSummary("skills", missing, targets).problem).toBe(".claude/skills/job-application-assistant/01-candidate-profile.md isn't in your job-search folder.");
  expect(cardSummary("profile", missing, targets).problem).toBe(cardSummary("skills", missing, targets).problem);
});
