import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applicationHref, routeFromHash, SCREENS, screenFromHash, screenHref, useHashRoute } from "./screens";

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
  const Probe = () => {
    const { screen, application } = useHashRoute();
    return `${screen} ${application}`;
  };
  const g = globalThis as { location?: unknown };
  const saved = Object.getOwnPropertyDescriptor(g, "location");
  Object.defineProperty(g, "location", { value: { hash: "#applications" }, configurable: true, writable: true });
  try {
    expect(renderToStaticMarkup(createElement(Probe))).toBe("applications null");
    (g.location as { hash: string }).hash = applicationHref("a1");
    expect(renderToStaticMarkup(createElement(Probe))).toBe("applications a1");
  } finally {
    if (saved) Object.defineProperty(g, "location", saved);
    else delete g.location;
  }
});

test("an application's hash opens Applications at that application, and every other hash names none", () => {
  for (const id of ["aedac3526d261", "a/b #1?", "<b>x</b>"]) expect(routeFromHash(applicationHref(id))).toEqual({ screen: "applications", application: id });
  expect(applicationHref("aedac3526d261")).toBe("#applications/aedac3526d261");
  expect(routeFromHash("#applications/")).toEqual({ screen: "applications", application: null });
  expect(routeFromHash("#applications/%E0%A4%A")).toEqual({ screen: "applications", application: null });
  for (const s of SCREENS) expect(routeFromHash(s.hash)).toEqual({ screen: s.key, application: null });
  expect(routeFromHash("#applicationsx")).toEqual({ screen: "jobs", application: null });
  expect(routeFromHash("#jobs/aedac3526d261")).toEqual({ screen: "jobs", application: null });
});
