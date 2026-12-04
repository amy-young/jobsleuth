import { expect, test } from "bun:test";
import { safeLink } from "./safeLink";

test("an http or https address is a link, returned as given", () => {
  expect(safeLink("http://jobs.example.com/a")).toBe("http://jobs.example.com/a");
  expect(safeLink("https://jobs.example.com/a")).toBe("https://jobs.example.com/a");
  expect(safeLink("HTTPS://jobs.example.com/a")).toBe("HTTPS://jobs.example.com/a");
  expect(safeLink("  https://jobs.example.com/a \n")).toBe("https://jobs.example.com/a");
});

test("anything else is not a link", () => {
  for (const url of ["javascript:alert(1)", " JavaScript:alert(1)", "java\tscript:alert(1)", "data:text/html,<b>x</b>",
    "mailto:someone@example.com", "/jobs/1", "jobs.example.com/a", "//jobs.example.com/a", "", "   ", null, undefined]) {
    expect({ url, link: safeLink(url) }).toEqual({ url, link: null });
  }
});
