import { expect, test } from "bun:test";
import { LANGUAGE_FALLBACK, languageNote, languageRule } from "./language";

test("a language flag shows its note, or Language flagged when it has none", () => {
  expect(languageNote({ note: "Requires German" })).toBe("Requires German");
  for (const note of [null, "", "  "]) expect({ note, shown: languageNote({ note }) }).toEqual({ note, shown: LANGUAGE_FALLBACK });
  expect(LANGUAGE_FALLBACK).toBe("Language flagged");
});

test("no language flag, no line", () => {
  expect(languageNote(null)).toBeNull();
});

test("an added job the language rule ruled out shows its note on the card, or Language flagged; any other job, nothing", () => {
  expect(languageRule({ ruledOut: "language", languageFlag: { note: "Needs fluent Japanese" } })).toBe("Needs fluent Japanese");
  expect(languageRule({ ruledOut: "language", languageFlag: { note: null } })).toBe(LANGUAGE_FALLBACK);
  expect(languageRule({ ruledOut: "language", languageFlag: null })).toBe(LANGUAGE_FALLBACK);
  expect(languageRule({ languageFlag: { note: "Needs fluent Japanese" } })).toBeNull();
  expect(languageRule({ ruledOut: "location", languageFlag: { note: "Needs fluent Japanese" } })).toBeNull();
});
