import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DocumentKind } from "../shared/documents";
import type { Snapshot } from "../shared/snapshot";
import { draftedDocuments, findDocument } from "./documents";
import { draftFilesIn } from "./runPolicy";

const PDF = "%PDF-1.4\n%fictional\n";
const WINDOWS = process.platform === "win32";

let base: string;
/** The job-search folder, inside `base`; beside it is a folder outside it. */
let folder: string;
let outside: string;

beforeEach(() => {
  // Its real path: a temp folder may be named by a short name (RUNNER~1 on CI), and findDocument answers real ones.
  base = realpathSync.native(mkdtempSync(join(tmpdir(), "documents-test-")));
  folder = join(base, "job-search");
  outside = join(base, "outside");
  for (const dir of [join(folder, "cv"), join(folder, "cover_letters"), outside]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(folder, "cv", "x.pdf"), PDF);
  writeFileSync(join(folder, "cover_letters", "y.pdf"), PDF);
  writeFileSync(join(outside, "x.pdf"), PDF);
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

/** What JobSleuth says to opening `path` as an application's document of `kind`. */
function open(path: string, kind: DocumentKind = "cv") {
  const application = { id: "a1", cv: null, coverLetter: null, [kind]: { path, compiled: true } };
  return findDocument({ applications: [application] } as unknown as Snapshot, "a1", kind, folder);
}
const status = (path: string, kind: DocumentKind = "cv") => {
  const found = open(path, kind);
  return found.ok ? 200 : found.status;
};

test("a CV and a cover letter inside their folders are found, by their real paths", () => {
  expect(open("cv/x.pdf")).toEqual({ ok: true, real: join(folder, "cv", "x.pdf"), name: "x.pdf" });
  expect(open("cover_letters/y.pdf", "coverLetter")).toMatchObject({ ok: true, name: "y.pdf" });
});

test("a path that leaves its folder, or that the system reads differently from how it is written, is refused", () => {
  const refused = [
    "cv/../cv/x.pdf",
    "./cv/x.pdf",
    "cv//x.pdf",
    "../outside/x.pdf",
    "cv/../../outside/x.pdf",
    join(folder, "cv", "x.pdf"),
    join(outside, "x.pdf"),
    "cv/x.pdf.",
    "cv/x.pdf ",
    "cv/x.pdf:evil",
    "cv/x.pdf::$DATA",
    "cv\\x.pdf",
    "/cv/x.pdf",
    "C:/cv/x.pdf",
    "C:cv/x.pdf",
    "\\\\?\\" + join(folder, "cv", "x.pdf"),
    "//server/share/cv/x.pdf",
    "~/cv/x.pdf",
    "cv",
    "",
  ];
  for (const path of refused) expect({ path, status: status(path) }).toEqual({ path, status: 403 });
});

test("each kind opens only from its own folder", () => {
  expect(status("cover_letters/y.pdf", "cv")).toBe(403);
  expect(status("cv/x.pdf", "coverLetter")).toBe(403);
});

test("only a regular file holding a PDF, named .pdf, is opened", () => {
  writeFileSync(join(folder, "cv", "notes.txt"), PDF);
  writeFileSync(join(folder, "cv", "fake.pdf"), "not a pdf at all");
  writeFileSync(join(folder, "cv", "short.pdf"), "%PD");
  mkdirSync(join(folder, "cv", "dir.pdf"));
  expect(status("cv/notes.txt")).toBe(403);
  expect(open("cv/fake.pdf")).toEqual({
    ok: false,
    status: 403,
    problem: "The CV this application lists isn't a PDF, so JobSleuth won't open it (cv/fake.pdf).",
  });
  expect(status("cv/short.pdf")).toBe(403);
  expect(status("cv/dir.pdf")).toBe(403);
});

test("a junction or link on the way is refused, wherever it points", () => {
  // Junctions need no privileges on Windows; elsewhere "junction" makes a plain link to a folder.
  symlinkSync(outside, join(folder, "cv", "out"), "junction");
  symlinkSync(join(folder, "cover_letters"), join(folder, "cv", "letters"), "junction");
  symlinkSync(join(folder, "cv"), join(folder, "cv", "self"), "junction");
  expect(status("cv/out/x.pdf")).toBe(403);
  expect(status("cv/letters/y.pdf")).toBe(403);
  expect(status("cv/self/x.pdf")).toBe(403);
  expect(status("cv/out/missing.pdf")).toBe(403);
});

test("a cv folder that is itself a junction out of the job-search folder is refused", () => {
  rmSync(join(folder, "cv"), { recursive: true });
  symlinkSync(outside, join(folder, "cv"), "junction");
  expect(status("cv/x.pdf")).toBe(403);
});

test("a file link is refused, even to a PDF inside the folder", () => {
  try {
    symlinkSync(join(outside, "x.pdf"), join(folder, "cv", "out.pdf"), "file");
    symlinkSync(join(folder, "cv", "x.pdf"), join(folder, "cv", "in.pdf"), "file");
    symlinkSync(join(folder, "cv", "nowhere.pdf"), join(folder, "cv", "broken.pdf"), "file");
  } catch (err) {
    // Windows makes file links only for an administrator or in developer mode.
    if (WINDOWS && (err as NodeJS.ErrnoException).code === "EPERM") return;
    throw err;
  }
  expect(status("cv/out.pdf")).toBe(403);
  expect(status("cv/in.pdf")).toBe(403);
  expect(status("cv/broken.pdf")).toBe(403);
});

test.if(WINDOWS)("on Windows, the same file in another case opens, and a short name is refused", () => {
  expect(open("CV/X.PDF")).toMatchObject({ ok: true, real: join(folder, "cv", "x.pdf") });
  mkdirSync(join(folder, "cv", "longfoldername"));
  writeFileSync(join(folder, "cv", "longfoldername", "x.pdf"), PDF);
  expect(status("cv/longfoldername/x.pdf")).toBe(200);
  // The volume makes short names only when it is set to.
  if (existsSync(join(folder, "cv", "LONGFO~1"))) expect(status("cv/LONGFO~1/x.pdf")).toBe(403);
});

test.if(process.platform === "linux")("on Linux, a name differing in case is another file", () => {
  expect(status("CV/X.PDF")).toBe(403);
  expect(status("cv/X.pdf")).toBe(404);
});

test("a run's documents are the newest PDF of each kind that is new since Draft it and that the guard opens", () => {
  const before = draftFilesIn(folder);
  expect(draftedDocuments(folder, before)).toEqual({ cv: null, coverLetter: null });

  // Not a document: a .tex, a .pdf that isn't one, a folder named .pdf, and PDFs anywhere but straight inside the two.
  writeFileSync(join(folder, "cv", "draft.tex"), "\documentclass{article}");
  writeFileSync(join(folder, "cv", "fake.pdf"), "not a pdf at all");
  mkdirSync(join(folder, "cv", "dir.pdf"));
  mkdirSync(join(folder, "cv", "deeper"));
  writeFileSync(join(folder, "cv", "deeper", "z.pdf"), PDF);
  mkdirSync(join(folder, "documents"));
  writeFileSync(join(folder, "documents", "cv.pdf"), PDF);
  writeFileSync(join(outside, "new.pdf"), PDF);
  expect(draftedDocuments(folder, before)).toEqual({ cv: null, coverLetter: null });

  // The newest of two new ones; the ones there before stay out, however recent.
  writeFileSync(join(folder, "cv", "older.pdf"), PDF);
  writeFileSync(join(folder, "cv", "newer.pdf"), PDF);
  writeFileSync(join(folder, "cover_letters", "new.pdf"), PDF);
  utimesSync(join(folder, "cv", "older.pdf"), new Date(2026, 0, 1), new Date(2026, 0, 1));
  utimesSync(join(folder, "cv", "newer.pdf"), new Date(2026, 0, 2), new Date(2026, 0, 2));
  utimesSync(join(folder, "cv", "x.pdf"), new Date(2026, 0, 3), new Date(2026, 0, 3));
  expect(draftedDocuments(folder, before)).toEqual({ cv: "cv/newer.pdf", coverLetter: "cover_letters/new.pdf" });
});

test("a run's documents are none when their folders aren't there", () => {
  rmSync(join(folder, "cv"), { recursive: true });
  rmSync(join(folder, "cover_letters"), { recursive: true });
  expect(draftedDocuments(folder, [])).toEqual({ cv: null, coverLetter: null });
});
