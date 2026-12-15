import { expect, test } from "bun:test";
import { afterPutBackFocus, hiddenJobsLink, hiddenNotice, hiddenWhen, putBackNotice } from "./hiddenText";
import { fixture } from "./testHelpers";

const job = fixture("demo-snapshot.json").jobs[0]!;

test("the notices name the job by company and title", () => {
  expect(hiddenNotice(job)).toBe("Hidden: Northwind Analytics — AI Enablement Lead.");
  expect(putBackNotice(job)).toBe("Put back: Northwind Analytics — AI Enablement Lead.");
  expect(hiddenJobsLink(2)).toBe("Hidden jobs (2)");
});

test("when a job was hidden reads as a local time, or just Hidden when it can't be read", () => {
  expect(hiddenWhen("2026-12-14T16:30:00.000Z")).toMatch(/^Hidden Dec 1[45], \d{1,2}:30 [AP]M$/);
  expect(hiddenWhen("not a time")).toBe("Hidden");
});

test("after Put back, focus goes to the next entry, else the one before, else to the job's card", () => {
  expect(afterPutBackFocus(["a", "b", "c"], "a")).toBe("b");
  expect(afterPutBackFocus(["a", "b", "c"], "b")).toBe("c");
  expect(afterPutBackFocus(["a", "b", "c"], "c")).toBe("b");
  expect(afterPutBackFocus(["a"], "a")).toBeNull();
  expect(afterPutBackFocus(["a"], "x")).toBeNull();
});
