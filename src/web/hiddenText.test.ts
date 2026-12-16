import { expect, test } from "bun:test";
import { OFFERED_WHYS } from "../shared/hidden";
import { afterPutBackFocus, hiddenWhen, notForMeLabel, undoStands, whyFromForm, whyLine } from "./hiddenText";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");

test("when a job was hidden or checked reads as a local time after its reason's word, or just the word when it can't be read", () => {
  // The time is local: pin the zone, since another test file may have left one set.
  const saved = process.env.TZ;
  process.env.TZ = "UTC";
  let when: string[];
  try {
    when = [hiddenWhen("marked_closed", "2026-12-14T16:30:00.000Z"), hiddenWhen("posting_closed", "2026-12-14T16:30:00.000Z")];
  } finally {
    process.env.TZ = saved ?? "UTC";
  }
  expect(when).toEqual(["Hidden Dec 14, 4:30 PM", "Checked Dec 14, 4:30 PM"]);
  expect(hiddenWhen("marked_closed", "not a time")).toBe("Hidden");
  expect(hiddenWhen("posting_closed", "not a time")).toBe("Checked");
});

test("after Put back, focus goes to the next entry, else the one before, else to the job's card", () => {
  expect(afterPutBackFocus(["a", "b", "c"], "a")).toBe("b");
  expect(afterPutBackFocus(["a", "b", "c"], "b")).toBe("c");
  expect(afterPutBackFocus(["a", "b", "c"], "c")).toBe("b");
  expect(afterPutBackFocus(["a"], "a")).toBeNull();
  expect(afterPutBackFocus(["a"], "x")).toBeNull();
});

test("the Undo notice stands only while its job isn't visible again, however it came back", () => {
  const [hidden, ...rest] = demo.jobs;
  expect(undoStands(hidden!.id, rest)).toBe(true);
  expect(undoStands(hidden!.id, demo.jobs)).toBe(false);
});

/** The form as Done hands it over: a `choices` entry per box checked, in the form's order, and the words. */
const form = (choices: readonly string[], words: string) => {
  const data = new FormData();
  for (const choice of choices) data.append("choices", choice);
  data.append("words", words);
  return data;
};

test("Done saves every choice checked and the trimmed words, and nothing when neither was given", () => {
  expect(whyFromForm(form([], ""))).toBeNull();
  expect(whyFromForm(form([], "  \n "))).toBeNull();
  expect(whyFromForm(form(["company"], ""))).toEqual({ choices: ["company"], words: null });
  expect(whyFromForm(form(["office_days", "pay_low", "role_kind"], " Five days. "))).toEqual({ choices: ["office_days", "pay_low", "role_kind"], words: "Five days." });
  expect(whyFromForm(form(OFFERED_WHYS, ""))).toEqual({ choices: [...OFFERED_WHYS], words: null });
  expect(whyFromForm(form([], "  Five days in the office.  "))).toEqual({ choices: [], words: "Five days in the office." });
  // Only what the form offers: an unknown value, or a key saved before check all that apply, is dropped.
  expect(whyFromForm(form(["seniority", "later_choice", "location", "other"], ""))).toEqual({ choices: ["seniority", "other"], words: null });
});

test("what didn't work reads as every choice's words, then the owner's words in quotes, or either alone", () => {
  expect(whyLine({ choices: ["company"], words: null })).toBe("The company");
  expect(whyLine({ choices: ["office_days", "pay_low", "role_kind"], words: null })).toBe("Too many office days, Pay too low, Wrong kind of role");
  expect(whyLine({ choices: [], words: "Too far." })).toBe("“Too far.”");
  expect(whyLine({ choices: ["seniority", "other"], words: "Too far." })).toBe("Too senior or too junior, Something else: “Too far.”");
  // Saved before check all that apply: in its own words.
  expect(whyLine({ choices: ["location"], words: "Five days in the office." })).toBe("Location or office days: “Five days in the office.”");
});

test("a card's Not for me is named with its words first, then the job", () => {
  const job = demo.jobs[0]!;
  expect(notForMeLabel(job)).toBe(`Not for me: ${job.company} — ${job.title}`);
});
