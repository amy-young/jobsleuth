import { expect, test } from "bun:test";
import type { Closing } from "../shared/snapshot";
import { APPLICATION_MISSING, stageText } from "./applicationText";
import {
  closingHeading,
  closingSourceText,
  closingWithinWindow,
  daysLeftText,
  noneClosingText,
} from "./closingWindow";
import { fixture, withClosing } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const [bluefin, quillmark, orchard] = demo.closingSoon.items as [Closing, Closing, Closing];

/** A fictional tracker item whose applicationId matches no application in the demo. */
const orphan: Closing = {
  deadline: "2026-11-25",
  days: 5,
  where: "tracker",
  applicationId: "a000000000000",
  jobId: null,
  company: "Tidewater Analytics",
  title: "Research Operations Lead",
  url: null,
  status: "Applied",
  score: null,
};

test("the demo's deadlines within its window come soonest first, the tracker one matched to its application", () => {
  const rows = closingWithinWindow(demo);
  expect(rows.map((row) => row.item.days)).toEqual([4, 7, 15]);
  expect(rows.every((row) => row.item.days <= demo.thresholds.closingWindowDays)).toBe(true);
  expect(rows[1]!.application?.id).toBe("aedac3526d261");
  expect(rows[0]!.application).toBeNull();
  expect(rows[2]!.application).toBeNull();
});

test("only items within the snapshot's window show, and an orphan tracker item shows without its application", () => {
  const snapshot = withClosing(demo, [quillmark, orchard, orphan, bluefin], 7);
  const rows = closingWithinWindow(snapshot);
  expect(rows.map((row) => row.item.company)).toEqual([bluefin.company, orphan.company, quillmark.company]);
  expect(rows.map(closingSourceText)).toEqual([
    "Scored match, not applied",
    APPLICATION_MISSING,
    `Your application · ${stageText(rows[2]!.application!)}`,
  ]);
  expect(snapshot.closingSoon.items[0]).toBe(quillmark); // the snapshot's own order is left alone
});

test("items with the same days left order by the earlier deadline", () => {
  const later = { ...bluefin, deadline: "2026-11-30", company: "Later" };
  const earlier = { ...bluefin, deadline: "2026-11-20", company: "Earlier" };
  const rows = closingWithinWindow(withClosing(demo, [later, earlier]));
  expect(rows.map((row) => row.item.company)).toEqual(["Earlier", "Later"]);
});

test("a past deadline is outside the window, and a window of 0 keeps only what closes today", () => {
  expect(closingWithinWindow(withClosing(demo, [{ ...bluefin, days: -1 }]))).toEqual([]);
  const today = { ...bluefin, days: 0 };
  expect(closingWithinWindow(withClosing(demo, [today, quillmark], 0)).map((row) => row.item)).toEqual([today]);
});

test("days left wording", () => {
  expect([0, 1, 4].map(daysLeftText)).toEqual(["Closes today", "1 day left", "4 days left"]);
});

test("the heading and the empty message say day for a 1-day window and days for any other", () => {
  expect(closingHeading(0)).toBe("Closing within 0 days");
  expect(closingHeading(1)).toBe("Closing within 1 day");
  expect(closingHeading(30)).toBe("Closing within 30 days");
  expect(noneClosingText(0)).toBe("Nothing closes within 0 days of the snapshot's date.");
  expect(noneClosingText(1)).toBe("Nothing closes within 1 day of the snapshot's date.");
  expect(noneClosingText(30)).toBe("Nothing closes within 30 days of the snapshot's date.");
});

test("a ranked item whose job is one of the applications by posting address names its stage, as a tracker item does", () => {
  const job = demo.jobs.find(({ id }) => id === bluefin.jobId)!;
  const draft = { ...demo.applications[0]!, id: "a-bluefin", bucket: "Drafted" as const, status: "drafted", source: `${job.url}#apply` };
  const rows = closingWithinWindow({ ...withClosing(demo, [bluefin]), applications: [...demo.applications, draft] });
  expect(rows[0]!.application?.id).toBe("a-bluefin");
  expect(closingSourceText(rows[0]!)).toBe("Your application · Drafted");
  // With no application at its address, it is still a scored match not applied to.
  expect(closingSourceText(closingWithinWindow(withClosing(demo, [bluefin]))[0]!)).toBe("Scored match, not applied");
});
