import { expect, test } from "bun:test";
import { documentHref, isDocumentKind } from "./documents";

test("a document's address holds the application id as one encoded part, whatever it contains", () => {
  expect(documentHref("a2b4ca8da4ec3", "cv")).toBe("/api/applications/a2b4ca8da4ec3/cv");
  const href = documentHref("../x/y?z#w", "coverLetter");
  expect(href).toBe("/api/applications/..%2Fx%2Fy%3Fz%23w/coverLetter");
  expect(new URL(href, "http://localhost").pathname.split("/")).toHaveLength(5);
});

test("only the listed kinds are document kinds", () => {
  expect(isDocumentKind("cv")).toBe(true);
  expect(isDocumentKind("coverLetter")).toBe(true);
  for (const other of ["toString", "constructor", "CV", "", 1, null]) expect(isDocumentKind(other)).toBe(false);
});
