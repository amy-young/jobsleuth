import { expect, test } from "bun:test";
import { LANGUAGE_FALLBACK, languageNote } from "./language";

test("a language flag shows its note, or Language flagged when it has none", () => {
  expect(languageNote({ note: "Requires German" })).toBe("Requires German");
  for (const note of [null, "", "  "]) expect({ note, shown: languageNote({ note }) }).toEqual({ note, shown: LANGUAGE_FALLBACK });
  expect(LANGUAGE_FALLBACK).toBe("Language flagged");
});

test("no language flag, no line", () => {
  expect(languageNote(null)).toBeNull();
});
