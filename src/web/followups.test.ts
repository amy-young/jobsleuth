import { expect, test } from "bun:test";
import type { Followup } from "../shared/snapshot";
import { listFollowups } from "./followups";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const base = demo.followups[0]!;
const followup = (change: Partial<Followup>): Followup => ({ ...base, ...change });
const quiet = (listed: ReturnType<typeof listFollowups>) => listed.map((l) => [l.followup.due, l.followup.daysQuiet]);

test("the demo's follow-ups each name their application, the longest quiet first", () => {
  const listed = listFollowups(demo.followups, demo.applications);
  expect(listed).toHaveLength(demo.followups.length);
  expect(listed.map((l) => l.followup.daysQuiet)).toEqual([23, 8]);
  for (const { followup, application } of listed) expect(application?.id).toBe(followup.applicationId);
});

test("due ones come first, and within the due ones and the rest the longest quiet come first", () => {
  const listed = listFollowups(
    [
      followup({ due: false, daysQuiet: 30 }),
      followup({ due: true, daysQuiet: 3 }),
      followup({ due: false, daysQuiet: 40 }),
      followup({ due: true, daysQuiet: 12 }),
    ],
    demo.applications,
  );
  expect(quiet(listed)).toEqual([
    [true, 12],
    [true, 3],
    [false, 40],
    [false, 30],
  ]);
});

test("follow-ups that tie keep snapshot order", () => {
  const first = followup({ action: "first" });
  const second = followup({ action: "second" });
  expect(listFollowups([first, second], demo.applications).map((l) => l.followup)).toEqual([first, second]);
});

test("a follow-up whose application is not in the snapshot is still listed, with no application", () => {
  const orphan = followup({ applicationId: "orphan0000000" });
  expect(listFollowups([orphan], demo.applications)).toEqual([{ followup: orphan, application: null }]);
});

test("when two applications share an id, the first one is named", () => {
  const app = demo.applications.find((a) => a.id === base.applicationId)!;
  const listed = listFollowups([base], [app, { ...app, company: "Second" }]);
  expect(listed[0]!.application).toBe(app);
});

test("no follow-ups list nothing, and the input is never reordered", () => {
  expect(listFollowups([], demo.applications)).toEqual([]);
  const input = [followup({ daysQuiet: 1 }), followup({ daysQuiet: 2 })];
  listFollowups(input, demo.applications);
  expect(input.map((f) => f.daysQuiet)).toEqual([1, 2]);
});
