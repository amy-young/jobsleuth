import { expect, test } from "bun:test";
import { findApplication } from "./findApplication";
import { fixture } from "./testHelpers";

const demo = fixture("demo-snapshot.json");
const app = demo.applications[0]!;

test("when two applications share an id, the first in snapshot order is named", () => {
  expect(findApplication([app, { ...app, company: "Second" }], app.id)).toBe(app);
});

test("an id no application has, or no id at all, names nothing", () => {
  expect(findApplication(demo.applications, "orphan0000000")).toBeNull();
  expect(findApplication(demo.applications, null)).toBeNull();
});
