import { expect, test } from "bun:test";
import { checkedName, checkingText, endingText, FLAGGED_POSTING, FOUND_HEADING, uncheckedBody, uncheckedHeading } from "./uncheckedText";

test("the notice is worded for one posting and for several", () => {
  expect(uncheckedHeading(1)).toBe("1 job posting still needs a check");
  expect(uncheckedHeading(10)).toBe("10 job postings still need a check");
  const lead = "Job postings sometimes contain hidden text written to mislead AI tools, which could make a score wrong. JobSleuth normally checks for this, but the check didn't run on ";
  expect(uncheckedBody(1)).toBe(`${lead}this one. Its score is probably fine.`);
  expect(uncheckedBody(10)).toBe(`${lead}these 10. Their scores are probably fine.`);
});

test("it stays calm: none of the alarming words", () => {
  for (const n of [1, 2]) {
    const words = `${uncheckedHeading(n)} ${uncheckedBody(n)} ${FLAGGED_POSTING} ${FOUND_HEADING}`.toLowerCase();
    for (const banned of ["blocked", "refused", "never allowed", "for safety"]) expect({ n, banned, found: words.includes(banned) }).toEqual({ n, banned, found: false });
  }
});

test("Check them now says where it is, then how it ended, for one and for several", () => {
  expect(checkingText(3, 10)).toBe("Checking 3 of 10…");
  const ended = (total: number, clear: number, flagged: number, unloaded: number) =>
    endingText({ total, clear, flagged: Array(flagged).fill(0), unloaded: Array(unloaded).fill(0) });
  expect(ended(10, 10, 0, 0)).toEqual({ clear: "All 10 are clear.", flagged: null, unloaded: null });
  expect(ended(1, 1, 0, 0)).toEqual({ clear: "It's clear.", flagged: null, unloaded: null });
  expect(ended(10, 9, 1, 0)).toEqual({ clear: "9 are clear.", flagged: "1 is worth a closer look:", unloaded: null });
  expect(ended(3, 1, 2, 0)).toEqual({ clear: "1 is clear.", flagged: "2 are worth a closer look:", unloaded: null });
  expect(ended(10, 8, 0, 2)).toEqual({
    clear: "8 are clear.",
    flagged: null,
    unloaded: "2 couldn't be checked because the posting didn't load. Read them yourself before you apply.",
  });
  expect(ended(1, 0, 0, 1)).toEqual({
    clear: null,
    flagged: null,
    unloaded: "1 couldn't be checked because the posting didn't load. Read it yourself before you apply.",
  });
  expect(ended(4, 0, 1, 3).flagged).toBe("1 is worth a closer look:");
  expect(checkedName({ company: "Northwind", title: "Lead" })).toBe("Northwind — Lead");
});
