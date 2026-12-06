import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { clearAndFocus, NoMatchNotice } from "./NoMatchNotice";

test("clearing runs the clear, then focuses the search box", () => {
  const calls: string[] = [];
  clearAndFocus(() => calls.push("clear"), { focus: () => calls.push("focus") });
  expect(calls).toEqual(["clear", "focus"]);
});

test("clearing with no search box only clears", () => {
  const calls: string[] = [];
  clearAndFocus(() => calls.push("clear"), null);
  expect(calls).toEqual(["clear"]);
});

test("the notice shows its text as text, with its button", () => {
  const html = renderToStaticMarkup(
    createElement(NoMatchNotice, { text: "No matches for “<img src=x onerror=alert(1)>”.", label: "Clear filters", onClear: () => {}, searchRef: { current: null } }),
  );
  expect(html).toBe(
    '<div class="notice" role="status"><p>No matches for “&lt;img src=x onerror=alert(1)&gt;”.</p><button type="button" class="clear">Clear filters</button></div>',
  );
});
