import { expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NoMatchNotice } from "./NoMatchNotice";

// The button's click handler, from the notice called as a plain function (it has no hooks).
const click = (onClear: () => void, search: { focus(): void }) =>
  NoMatchNotice({ text: "", label: "", onClear, searchRef: { current: search as HTMLInputElement } }).props.children[1].props.onClick();

test("the button clears, then focuses the search box", () => {
  const calls: string[] = [];
  click(() => calls.push("clear"), { focus: () => calls.push("focus") });
  expect(calls).toEqual(["clear", "focus"]);
});

test("the notice shows its text as text, with its button", () => {
  const html = renderToStaticMarkup(
    createElement(NoMatchNotice, { text: "No matches for “<img src=x onerror=alert(1)>”.", label: "Clear filters", onClear: () => {}, searchRef: { current: null } }),
  );
  expect(html).toBe(
    '<div class="notice" role="status"><p>No matches for “&lt;img src=x onerror=alert(1)&gt;”.</p><button type="button" class="clear">Clear filters</button></div>',
  );
});
