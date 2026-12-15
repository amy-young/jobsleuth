import { expect, test } from "bun:test";
import { afterPutBackFocus, hiddenWhen, notForMeLabel, undoStands, whyLine, whyToSave } from "./hiddenText";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");

test("when a job was hidden reads as a local time, or just Hidden when it can't be read", () => {
  // The time is local: pin the zone, since another test file may have left one set.
  const saved = process.env.TZ;
  process.env.TZ = "UTC";
  let when: string;
  try {
    when = hiddenWhen("2026-12-14T16:30:00.000Z");
  } finally {
    process.env.TZ = saved ?? "UTC";
  }
  expect(when).toBe("Hidden Dec 14, 4:30 PM");
  expect(hiddenWhen("not a time")).toBe("Hidden");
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

test("Done saves the choice and the trimmed words, and nothing when neither was given", () => {
  expect(whyToSave(null, "")).toBeNull();
  expect(whyToSave(null, "  \n ")).toBeNull();
  expect(whyToSave("company", "")).toEqual({ choice: "company", words: null });
  expect(whyToSave(null, "  Five days in the office.  ")).toEqual({ choice: null, words: "Five days in the office." });
  expect(whyToSave("location", " Five days. ")).toEqual({ choice: "location", words: "Five days." });
});

test("what didn't work reads as the choice's words, the owner's words in quotes, or both", () => {
  expect(whyLine({ choice: "company", words: null })).toBe("The company");
  expect(whyLine({ choice: null, words: "Too far." })).toBe("“Too far.”");
  expect(whyLine({ choice: "location", words: "Five days in the office." })).toBe("Location or office days: “Five days in the office.”");
});

test("a card's Not for me is named with its words first, then the job", () => {
  const job = demo.jobs[0]!;
  expect(notForMeLabel(job)).toBe(`Not for me: ${job.company} — ${job.title}`);
});
