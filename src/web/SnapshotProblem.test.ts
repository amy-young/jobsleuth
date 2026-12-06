import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SnapshotProblem } from "./SnapshotProblem";

test("says what is wrong with the snapshot and which file", () => {
  const html = renderToStaticMarkup(
    createElement(SnapshotProblem, { problem: "Snapshot file not found.", path: "/home/someone/snapshot.json" }),
  );
  expect(html).toContain('role="alert"');
  expect(html).toContain("Snapshot file not found.");
  expect(html).toContain("/home/someone/snapshot.json");
});

test("a long unbroken problem wraps rather than overflowing a narrow screen", () => {
  const html = renderToStaticMarkup(createElement(SnapshotProblem, { problem: "x".repeat(200), path: "/tmp/s.json" }));
  expect(html).toMatch(/<p role="alert" style="overflow-wrap:anywhere">/);
});

test("markup in the problem or the path shows as text", () => {
  const html = renderToStaticMarkup(
    createElement(SnapshotProblem, { problem: "<script>alert(1)</script>", path: "/tmp/<img src=x onerror=alert(1)>.json" }),
  );
  expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  expect(html).toContain("&lt;script&gt;");
  expect(html).not.toContain("<img");
  expect(html).not.toContain("<script");
});
