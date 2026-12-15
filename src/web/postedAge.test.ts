import { expect, test } from "bun:test";
import { postedAgeText } from "./postedAge";

const today = "2026-11-20";

test("a posting's age reads in days, then weeks from 14 days, then months from 63", () => {
  for (const [posted, text] of [
    ["2026-11-20", "Posted today"],
    ["2026-11-19", "Posted yesterday"],
    ["2026-11-16", "Posted 4 days ago"],
    ["2026-11-07", "Posted 13 days ago"],
    ["2026-11-06", "Posted 2 weeks ago"],
    ["2026-10-09", "Posted 6 weeks ago"],
    ["2026-09-19", "Posted 8 weeks ago"],
    ["2026-09-18", "Posted 2 months ago"],
  ]) expect(postedAgeText(posted!, today)).toBe(text!);
});

test("the age counts calendar days across a month, a year and a daylight saving change", () => {
  expect(postedAgeText("2026-10-31", "2026-11-01")).toBe("Posted yesterday");
  expect(postedAgeText("2026-11-01", "2026-11-02")).toBe("Posted yesterday");
  expect(postedAgeText("2026-12-31", "2027-01-01")).toBe("Posted yesterday");
});

test("an unknown date, a date after today and one that is not a date show nothing", () => {
  expect(postedAgeText(null, today)).toBeNull();
  expect(postedAgeText("2026-11-21", today)).toBeNull();
  expect(postedAgeText("soon", today)).toBeNull();
});
