import { expect, test } from "bun:test";
import type { Closing } from "../shared/snapshot";
import { stageText } from "./applicationText";
import {
  closingHeading,
  closingSourceText,
  closingWithinWindow,
  daysLeftText,
  MISSING_APPLICATION,
  noneClosingText,
} from "./closingWindow";
import { fixture, orphan, withClosing } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const [bluefin, quillmark, orchard] = demo.closingSoon.items as [Closing, Closing, Closing];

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
    "Ranked match, not applied",
    MISSING_APPLICATION,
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

test("the wording", () => {
  expect([0, 1, 4].map(daysLeftText)).toEqual(["Closes today", "1 day left", "4 days left"]);
  expect(closingHeading(30)).toBe("Closing within 30 days");
  expect(noneClosingText(7)).toBe("Nothing closes within 7 days of the snapshot's date.");
});
