import { expect, test } from "bun:test";
import { uncheckedBody, uncheckedHeading } from "./uncheckedText";

test("the notice is worded for one posting and for several", () => {
  expect(uncheckedHeading(1)).toBe("1 job posting still needs a check");
  expect(uncheckedHeading(10)).toBe("10 job postings still need a check");
  const lead = "Job postings sometimes contain hidden text written to mislead AI tools, which could make a score wrong. JobSleuth normally checks for this, but the check didn't run on ";
  expect(uncheckedBody(1)).toBe(`${lead}this one. Its score is probably fine.`);
  expect(uncheckedBody(10)).toBe(`${lead}these 10. Their scores are probably fine.`);
});

test("it stays calm: none of the alarming words", () => {
  for (const n of [1, 2]) {
    const words = `${uncheckedHeading(n)} ${uncheckedBody(n)}`.toLowerCase();
    for (const banned of ["blocked", "refused", "never allowed", "for safety"]) expect({ n, banned, found: words.includes(banned) }).toEqual({ n, banned, found: false });
  }
});
