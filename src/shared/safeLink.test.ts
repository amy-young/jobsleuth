import { expect, test } from "bun:test";
import { MAX_POSTING, postingLink, safeLink } from "./safeLink";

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

test("a posting link is any http or https address, as the URL parser writes it", () => {
  expect(postingLink("https://jobs.example.com/a")).toEqual({ url: "https://jobs.example.com/a" });
  expect(postingLink("  HTTP://Jobs.Example.com/a b\n")).toEqual({ url: "http://jobs.example.com/a%20b" });
});

test("a posting link refuses other schemes, non-addresses, empty and overlong text, each with its reason", () => {
  for (const text of ["javascript:alert(1)", "file:///C:/Users/x.txt", "data:text/html,<b>x</b>", "mailto:a@example.com", "ftp://example.com/a"]) {
    expect({ text, answer: postingLink(text) }).toEqual({ text, answer: { problem: "Only http and https links can be used." } });
  }
  for (const text of ["jobs.example.com/a", "/jobs/1", "https://", "http://exa mple.com"]) {
    expect({ text, answer: postingLink(text) }).toEqual({ text, answer: { problem: "That isn't a web address. Paste the whole link, starting with https://." } });
  }
  for (const text of ["", "   ", null, undefined]) expect(postingLink(text)).toEqual({ problem: "Paste the link to the job posting." });
  expect(postingLink(`https://example.com/${"a".repeat(MAX_POSTING)}`)).toEqual({ problem: `A posting link can be at most ${MAX_POSTING} characters.` });
});
