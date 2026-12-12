import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SCREENS, screenFromHash, screenHref, useHashScreen } from "./screens";

test("each screen's hash opens it, and an empty, unknown or bare hash opens the match list", () => {
  expect(screenFromHash("#overview")).toBe("overview");
  expect(screenFromHash("#jobs")).toBe("jobs");
  expect(screenFromHash("#applications")).toBe("applications");
  expect(screenFromHash("#research")).toBe("research");
  expect(screenFromHash("#reports")).toBe("reports");
  expect(screenFromHash("#runs")).toBe("runs");
  for (const hash of ["", "#", "#overvieww", "overview", "applications", "reports"]) expect(screenFromHash(hash)).toBe("jobs");
});

test("a link to a screen goes to that screen's own hash", () => {
  for (const s of SCREENS) expect(screenFromHash(screenHref(s.key))).toBe(s.key);
  expect(screenHref("jobs")).toBe("#jobs");
});

test("a page loaded with a screen's hash opens that screen", () => {
  const Probe = () => useHashScreen();
  const g = globalThis as { location?: unknown };
  const saved = Object.getOwnPropertyDescriptor(g, "location");
  Object.defineProperty(g, "location", { value: { hash: "#applications" }, configurable: true, writable: true });
  try {
    expect(renderToStaticMarkup(createElement(Probe))).toBe("applications");
  } finally {
    if (saved) Object.defineProperty(g, "location", saved);
    else delete g.location;
  }
});
