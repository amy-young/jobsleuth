import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { applicationHref, jobHref, routeFromHash, runJobsHref, SCREENS, screenFromHash, screenHref, useHashRoute } from "./screens";

test("each screen's hash opens it, and an empty, unknown or bare hash opens the match list", () => {
  expect(screenFromHash("#overview")).toBe("overview");
  expect(screenFromHash("#jobs")).toBe("jobs");
  expect(screenFromHash("#applications")).toBe("applications");
  expect(screenFromHash("#research")).toBe("research");
  expect(screenFromHash("#reports")).toBe("reports");
  expect(screenFromHash("#runs")).toBe("runs");
  expect(screenFromHash("#profile")).toBe("profile");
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
  for (const id of ["aedac3526d261", "a/b #1?", "<b>x</b>"]) expect(routeFromHash(applicationHref(id))).toEqual({ screen: "applications", application: id, run: null, job: null });
  expect(applicationHref("aedac3526d261")).toBe("#applications/aedac3526d261");
  expect(routeFromHash("#applications/")).toEqual({ screen: "applications", application: null, run: null, job: null });
  expect(routeFromHash("#applications/%E0%A4%A")).toEqual({ screen: "applications", application: null, run: null, job: null });
  for (const s of SCREENS) expect(routeFromHash(s.hash)).toEqual({ screen: s.key, application: null, run: null, job: null });
  expect(routeFromHash("#applicationsx")).toEqual({ screen: "jobs", application: null, run: null, job: null });
  expect(routeFromHash("#jobs/aedac3526d261")).toEqual({ screen: "jobs", application: null, run: null, job: null });
});

test("a run's hash opens Job matches at that run's jobs; an empty or broken id is Job matches with all jobs", () => {
  for (const id of ["0b0e8f0c-4a3c-4a7e-9d43-2f1f0a1d6c11", "a/b #1?", "<b>x</b>"]) expect(routeFromHash(runJobsHref(id))).toEqual({ screen: "jobs", application: null, run: id, job: null });
  expect(runJobsHref("r1")).toBe("#jobs/run/r1");
  expect(routeFromHash("#jobs/run/")).toEqual({ screen: "jobs", application: null, run: null, job: null });
  expect(routeFromHash("#jobs/run/%E0%A4%A")).toEqual({ screen: "jobs", application: null, run: null, job: null });
  expect(routeFromHash("#jobs/runs/r1")).toEqual({ screen: "jobs", application: null, run: null, job: null });
});

test("a job's hash opens Job matches with that job's details open; an empty or broken id opens none", () => {
  for (const id of ["j434bc92c9f58", "a/b #1?", "<b>x</b>"]) expect(routeFromHash(jobHref(id))).toEqual({ screen: "jobs", application: null, run: null, job: id });
  expect(jobHref("j1")).toBe("#jobs/job/j1");
  expect(routeFromHash("#jobs/job/")).toEqual({ screen: "jobs", application: null, run: null, job: null });
  expect(routeFromHash("#jobs/job/%E0%A4%A")).toEqual({ screen: "jobs", application: null, run: null, job: null });
});
