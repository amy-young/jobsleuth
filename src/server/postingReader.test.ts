import { expect, test } from "bun:test";
import type { Job } from "../shared/snapshot";
import { fixture } from "../web/testHelpers";
import { LOCAL_LINK, setLookup } from "./localLink";
import { closedOutcome, postingStatus, readerArgs, readPosting } from "./postingReader";
import { decide } from "./runPolicy";
import { JOB_SEARCH, setEnv } from "./runTestHelpers";

// AI Job Search's posting reader, as JobSleuth starts it without Claude: the stand-in CLI in the pretend folder
// (fixtures/job-search/.agents/skills/demo) piped into the stand-in guard (PYTHON_PATH, set by src/testSetup.ts).

const [job] = fixture("closed-check-snapshot.json").jobs as [Job];
const at = (path: string, more: Partial<Job> = {}): Job => ({ ...job, url: `https://jobs.example.com/demo${path}`, ...more });

test("the reader is started in exactly the form JobSleuth's policy lets a run start unasked, from a list of arguments", () => {
  const args = readerArgs(JOB_SEARCH, job);
  if (!("argv" in args)) throw new Error(args.reason);
  expect(decide({ tool: "Bash", input: { command: args.command }, cwd: JOB_SEARCH, id: "t1" }, JOB_SEARCH, { type: "rank", drafting: null, suggestions: [] })).toEqual({ verdict: "allow", reads: job.url! });
  expect(args.url).toBe(job.url!);
  expect(args.argv).toContain(".agents/skills/demo/cli/src/cli.ts");
  expect(args.argv).toContain(job.url!);
  expect(args.argv.some((word) => /[|;&]/.test(word))).toBe(false);
});

test("each kind of posting comes to closed, open, on a site that doesn't say, or couldn't be checked, and only the closed banner is closed", async () => {
  const outcomes = await Promise.all(
    ["/closed/a", "/open/a", "/signin/a", "/likely/a", "/missing/a", "/error/a", "/no-status/a", "/open/nodescription/a", "/nodescription/a", "/closed/nodescription/a"].map(async (path) => [path, closedOutcome(await readPosting(JOB_SEARCH, at(path)))]),
  );
  expect(Object.fromEntries(outcomes)).toEqual({
    "/closed/a": "closed",
    "/open/a": "open",
    "/signin/a": "unchecked",
    "/likely/a": "unchecked", // the owner's banner-only decision
    "/missing/a": "unchecked",
    "/error/a": "unchecked",
    "/no-status/a": "silent", // read whole, on a site that doesn't say
    // The reader's "(no description)": a sign-in page, not a posting that was read, whatever its Status says...
    "/open/nodescription/a": "unchecked",
    "/nodescription/a": "unchecked",
    // ...except the closed banner, which still hides the job.
    "/closed/nodescription/a": "closed",
  });
});

test("a read gives the guard's verdict, findings and the cleaned text; a 404 gives the CLI's code; a 429 is a slow-down", async () => {
  const read = await readPosting(JOB_SEARCH, at("/open/a"));
  expect(read).toMatchObject({ kind: "read", verdict: "posting_guard: clean", findings: {} });
  expect(read.kind === "read" && postingStatus(read.text)).toBe("ACTIVE");
  expect(await readPosting(JOB_SEARCH, at("/missing/a"))).toEqual({ kind: "failed", code: "NOT_FOUND", message: "Job not found (404)" });
  expect(await readPosting(JOB_SEARCH, { ...job, url: "https://slow.example.com/demo/open/a" })).toEqual({ kind: "slowDown" });
});

test("a read that takes too long is ended and counts as couldn't be checked", async () => {
  const read = await readPosting(JOB_SEARCH, at("/hang/a"), { timeoutMs: 300 });
  expect(read).toMatchObject({ kind: "failed", code: "TIMEOUT" });
  expect(closedOutcome(read)).toBe("unchecked");
});

test("nothing is started for a job with no portal, a portal that isn't one folder, no CLI there, or no posting link", async () => {
  for (const portal of [null, "", ".", "..", "../demo", "demo/../demo", "demo\\x", "freehire-search"]) {
    expect(await readPosting(JOB_SEARCH, at("/closed/a", { portal }))).toMatchObject({ kind: "noReader" });
  }
  for (const url of [null, "javascript:alert(1)", "not a link"]) expect(readerArgs(JOB_SEARCH, { ...job, url })).toHaveProperty("reason");
  const restore = setEnv({ PYTHON_PATH: "no-such-python-here" });
  try {
    expect(readerArgs(JOB_SEARCH, job)).toEqual({ reason: "Python wasn't found (no-such-python-here)." });
  } finally {
    restore();
  }
});

test("a posting on this computer or the home network, by its link or the address its name resolves to, is never read", async () => {
  // Read, each of these would be open: the stand-in reader goes by the path alone.
  const local = ["http://localhost:1/demo/open/a", "http://127.0.0.1/demo/open/a", "http://[::1]/demo/open/a", "http://192.168.1.20/demo/open/a"];
  for (const url of local) expect(await readPosting(JOB_SEARCH, at("", { url }))).toEqual({ kind: "failed", code: "LOCAL", message: LOCAL_LINK });
  const previous = setLookup(async () => ["10.0.0.7"]);
  try {
    const read = await readPosting(JOB_SEARCH, at("/open/a"));
    expect(read).toEqual({ kind: "failed", code: "LOCAL", message: LOCAL_LINK });
    expect(closedOutcome(read)).toBe("unchecked");
    setLookup(async () => ["203.0.113.10"]);
    expect(closedOutcome(await readPosting(JOB_SEARCH, at("/open/a")))).toBe("open");
  } finally {
    setLookup(previous);
  }
});

test("the status is the first line that starts with Status:, or none", () => {
  expect(postingStatus("Title: x\nStatus: CLOSED / EXPIRED\nStatus: ACTIVE")).toBe("CLOSED / EXPIRED");
  expect(postingStatus("Title: x\n  Status: ACTIVE\nThe Status: line")).toBeNull();
});
