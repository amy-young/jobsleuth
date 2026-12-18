import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Profile } from "../shared/profile";
import type { ChangeSet } from "../shared/run";
import { readProfile } from "../server/profile";
import { placeProfile, tempDir } from "../server/runTestHelpers";
import { boldRuns, boxAfter, cardSummary, type CardKey, changedParts, changePlaceName, changeStatus, changeSummary, partBlocks, payBehindFigures, payBehindQuiet, problemText } from "./profileText";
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
    muted: "and 6 more",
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

test("the exclusions card counts list items only, never the instruction sentence above them", () => {
  const note = "Leave these out of search results and never rank them, whatever the role.";
  const entries = (texts: string[]) => texts.map((text) => ({ text, template: false }));
  for (const [items, big] of [
    [[], "0 companies"],
    [["Quillmoor Staffing"], "1 company"],
    [["Quillmoor Staffing", "Brightwater Recruiting"], "2 companies"],
  ] as const) {
    const profile: Profile = { ...full, skip: { ...full.skip, notes: [note], lines: entries([...items]) }, rolesAndPay: { ...full.rolesAndPay, notes: [note], lines: entries([...items]) } };
    const said = cardSummary("exclusions", profile, targets);
    expect(said.big).toBe(big);
    expect(said.lines).toEqual(items.slice(0, 1));
    expect(said.muted).toBe(["No role or pay rules", "1 role or pay rule", "2 role or pay rules"][items.length]!);
  }
});

test("bold is each `**…**` pair, nothing else; an unmatched `**` stays as typed", () => {
  expect(boldRuns("**Fits:** remote, **two** days")).toEqual([
    { text: "Fits:", strong: true },
    { text: " remote, ", strong: false },
    { text: "two", strong: true },
    { text: " days", strong: false },
  ]);
  for (const text of ["no marks", "a ** b", "**open", "*one* and `code` and [link](https://example.org)", "** spaced **", ""]) expect(boldRuns(text)).toEqual([{ text, strong: false }]);
});

test("a part's `###` to `######` lines are headings; the lines between them are kept as typed", () => {
  expect(partBlocks("Intro **x**\n\n### Data ##\n- SQL\n  indented\n#### Deeper\n## not a part heading\n####### seven")).toEqual([
    { heading: null, text: "Intro **x**" },
    { heading: 3, text: "Data" },
    { heading: null, text: "- SQL\n  indented" },
    { heading: 4, text: "Deeper" },
    { heading: null, text: "## not a part heading\n####### seven" },
  ]);
});

test("a change's places are named in plain words, and the review card counts every place it reaches and names those not found", () => {
  expect(changePlaceName("locationFilter")).toBe("Search rules (Location Filter)");
  expect(changePlaceName("flexibility")).toBe("Scoring rules (Flexibility)");
  expect(changePlaceName("candidateLocation")).toBe("Your main profile file (CLAUDE.md, Candidate Profile)");
  const edits = (...places: ("locationFilter" | "locationRules" | "flexibility" | "candidateLocation")[]) => places.map((place) => ({ place }) as ChangeSet["edits"][number]);
  expect(changeSummary({ edits: edits("locationFilter"), missing: [] })).toEqual(["Changes 1 place: search rules. Everything else stays the same."]);
  expect(changeSummary({ edits: edits("locationFilter", "locationRules", "flexibility", "candidateLocation", "candidateLocation"), missing: [] })).toEqual([
    "Changes 5 places: search rules, scoring rules and your main profile file. Everything else stays the same.",
  ]);
  // A place that wasn't there says so by its file, in place of "Everything else stays the same".
  expect(changeSummary({ edits: edits("locationFilter"), missing: [{ place: "candidateLocation", file: "CLAUDE.md" }, { place: "flexibility", file: "04.md" }] })).toEqual([
    "Changes 1 place: search rules.",
    "CLAUDE.md: no location lines found in Candidate Profile, so it won't change.",
    "04.md: no Flexibility line found under Life situation alignment, so it won't change.",
  ]);
});

// A change's two versions with their marked words in brackets.
const marks = (before: string, after: string) => {
  const parts = changedParts(before, after);
  const show = (side: typeof parts.was) => side.map(({ text, marked }) => (marked ? `[${text}]` : text)).join("");
  return { was: show(parts.was), now: show(parts.now) };
};

test("only the words a change takes out and puts in are marked, line by line", () => {
  expect(marks("- Hybrid, at most 2 office days", "- Hybrid, at most 3 office days")).toEqual({ was: "- Hybrid, at most [2] office days", now: "- Hybrid, at most [3] office days" });
  expect(marks("- Lakeport (including Westbay, Northfield)", "- Lakeport (including Westbay)")).toEqual({ was: "- Lakeport (including Westbay[, Northfield])", now: "- Lakeport (including Westbay)" });
  expect(marks("- 5 office days a week", "- 4 or more office days a week")).toEqual({ was: "- [5] office days a week", now: "- [4 or more] office days a week" });
  expect(marks("- two words", "- one")).toEqual({ was: "- [two words]", now: "- [one]" });
  expect(marks("same", "same")).toEqual({ was: "same", now: "same" });
  // A list of places grown by one: the words in between stay unmarked, and the next line isn't reached.
  const area = (places: string) => `- **Location:** ${places}\n- **Work arrangement:** hybrid`;
  expect(marks(area("Lakeport, Westbay or Northfield"), area("Lakeport, Westbay, Northfield or Eastvale"))).toEqual({
    was: area("Lakeport, Westbay [or] Northfield"),
    now: area("Lakeport, Westbay[,] Northfield [or Eastvale]"),
  });
  for (const [before, after] of [[area("a b"), area("c d")], ["x\ny", "z"], ["one", "two\nthree"]]) {
    const { was, now } = changedParts(before!, after!);
    for (const part of [...was, ...now]) expect({ part, crosses: part.marked && part.text.includes("\n") }).toEqual({ part, crosses: false });
  }
});

test("a change that only adds a line, or words at the end, start or middle of a line, strikes nothing and marks only what it adds", () => {
  const line = "- Remote or hybrid, at most 2 office days";
  expect(marks(line, `${line}\n- On-site within 5 miles of home`)).toEqual({ was: line, now: `${line}\n[- On-site within 5 miles of home]` });
  expect(marks(line, `${line} a week`)).toEqual({ was: line, now: `${line} [a week]` });
  expect(marks("remote or hybrid", "Fully remote or hybrid")).toEqual({ was: "remote or hybrid", now: "[Fully] remote or hybrid" });
  expect(marks("- 2 office days", "- At most 2 office days")).toEqual({ was: "- 2 office days", now: "- [At most] 2 office days" });
  expect(marks("- at most 2 days", "- at most 2 office days")).toEqual({ was: "- at most 2 days", now: "- at most 2 [office] days" });
});


test("the status line says what became of the latest change run, and Change my request gives the words back to the box", () => {
  const said = (outcome: Parameters<typeof changeStatus>[0]["change"]["outcome"], status: "running" | "finished" | "stopped" = "finished", problem: string | null = null) =>
    changeStatus({ status, change: { section: "location", request: "x", missing: [], edits: [], outcome, problem } });
  expect(said("suggesting", "running")).toEqual({ tone: null, text: "Claude is working out the exact change. Nothing is saved yet." });
  expect(said("waiting")?.text).toBe("Claude's suggested change is ready to review.");
  expect(said("saved")).toEqual({ tone: "saved", text: "Approved and saved. Find jobs and Score jobs follow the new rule from now on." });
  // What reads the files a section changes.
  const saved = (section: "careerAreas" | "profile") => changeStatus({ status: "finished", change: { section, request: "x", missing: [], edits: [], outcome: "saved", problem: null } })?.text;
  expect(saved("careerAreas")).toBe("Approved and saved. Find jobs searches your career areas as they are now from its next run.");
  expect(saved("profile")).toBe("Approved and saved. Score jobs and applications use your profile as it is now from their next run.");
  expect(said("notSaved", "finished", "JobSleuth couldn't save CLAUDE.md, so it saved none of the files.")).toEqual({ tone: "err", text: "JobSleuth couldn't save CLAUDE.md, so it saved none of the files." });
  expect(said("unanswered", "stopped")?.tone).toBe("err");
  expect(said("none")?.text).toContain("didn't suggest a change");
  expect(boxAfter("reword", "Up to 3 office days.")).toBe("Up to 3 office days.");
  expect(boxAfter("decline", "Up to 3 office days.")).toBe("");
  expect(boxAfter("approve", "Up to 3 office days.")).toBe("");
});

test("Pay's offer names each figure, old and new, in the snapshot's money, and its quiet note counts the places", () => {
  const behind = { figures: [{ key: "floor" as const, was: 85, now: 90 }, { key: "optimum" as const, was: 125, now: 140 }], lines: [{ place: "payCandidate" as const, file: "CLAUDE.md", line: 11, text: "x" }], quiet: true };
  expect(payBehindFigures(behind, targets)).toEqual(["Minimum: $85K, now $90K", "Ideal: $125K, now $140K"]);
  expect(payBehindQuiet(behind)).toBe("Your rules still use your old pay in 1 place.");
  expect(payBehindQuiet({ ...behind, lines: [...behind.lines, ...behind.lines] })).toBe("Your rules still use your old pay in 2 places.");
  const ended = (outcome: "saved" | "none") => changeStatus({ status: "finished", change: { section: "pay", request: "x", missing: [], edits: [], outcome, problem: null } })?.text;
  expect(ended("saved")).toBe("Approved and saved. Score jobs uses your new pay from its next run.");
  expect(ended("none")).toBe("Claude found no line about your own pay to change, so your rules stay as they are. The run panel says why.");
});
