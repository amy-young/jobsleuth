import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SnapshotScreen } from "./App";

test("a snapshot problem answer shows the problem and the path, not the job matches", () => {
  const html = renderToStaticMarkup(
    createElement(SnapshotScreen, { problem: "Snapshot file not found.", path: "/home/someone/snapshot.json" }),
  );
  expect(html).toContain("Snapshot file not found.");
  expect(html).toContain("/home/someone/snapshot.json");
  expect(html).not.toContain("Job matches");
});
