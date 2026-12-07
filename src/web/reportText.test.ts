import { expect, test } from "bun:test";
import { NO_REPORTS_BOX, noReportText, REPORTS, reportFor, reportsBoxFrom } from "./reportText";

test("each report's keywords pick it as a word of the question, in any case and with a plural ending", () => {
  for (const r of REPORTS) {
    for (const k of r.keywords) {
      expect(reportFor(k)).toBe(r.key);
      expect(reportFor(`What about ${k.toUpperCase()} here?`)).toBe(r.key);
      expect(reportFor(`Any ${k}s?`)).toBe(r.key);
    }
  }
});

test("a keyword inside a longer word does not pick its report", () => {
  for (const q of ["Which companies are closing soon?", "Compare deadlines", "What deadlines are coming up at these companies?"]) {
    expect(reportFor(q)).toBe("deadlines");
  }
  for (const q of ["My laptop", "Each individual", "Payroll"]) expect(reportFor(q)).toBeNull();
});

test("when two reports match, the first in the list wins", () => {
  const [first, second] = REPORTS;
  expect(reportFor(`${second!.keywords[0]} and ${first!.keywords[0]}`)).toBe(first!.key);
});

test("an empty, blank or unmatched question picks no report", () => {
  for (const q of ["", "   ", "Which recruiter replied?", "<img src=x onerror=alert(1)>"]) expect(reportFor(q)).toBeNull();
});

test("a stored box that is not valid falls back to the empty box; a stored string is kept", () => {
  for (const v of [undefined, null, 5, "pay", [], [{ query: "pay" }], {}, { query: 5 }, { query: null }]) {
    expect(reportsBoxFrom(v)).toEqual(NO_REPORTS_BOX);
  }
  expect(reportsBoxFrom({ query: "When is it due?" })).toEqual({ query: "When is it due?" });
});

test("the no-report line asks for a question when the box is empty and names the question otherwise", () => {
  expect(noReportText("")).toBe("Ask a question or choose a report.");
  expect(noReportText("  ")).toBe("Ask a question or choose a report.");
  expect(noReportText("  who replied? ")).toBe(
    "Nothing in your snapshot contains “who replied?”. Search for a word such as a company or a technology, or choose a report.",
  );
});
