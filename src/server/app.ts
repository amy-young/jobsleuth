import { type Context, Hono } from "hono";
import type { Database } from "bun:sqlite";
import { DOCUMENT_KINDS, isDocumentKind } from "../shared/documents";
import { HIDE_REASONS, isHideReason, isOfferedWhy, WHY_WORDS_MAX } from "../shared/hidden";
import { CHANGE_CHOICES, cleanLine, type HistoryAnswer, isProfileSection, isRunType, type JobTypesAnswer, MAX_ANSWER, MAX_FOCUS, MAX_PASTED, MAX_REQUEST, RUN_TYPES } from "../shared/run";
import { postingLink } from "../shared/safeLink";
import { AVOID_LISTS, type AvoidSave, type PaySave, type ProfileAnswer, type ProfileSaved } from "../shared/profile";
import { type Job, uncheckedJobs } from "../shared/snapshot";
import { hideJob, noteWhy, pastRuns, putBackJob, quietPayBehind, recordEvent, runDocument, runIndex } from "./db";
import { historyPage, historyQuery, NOT_IN_HISTORY } from "./history";
import { checkDocument, findDocument, type Found } from "./documents";
import { snapshotAnswer } from "./hiddenJobs";
import { readJobTypes } from "./jobTypes";
import { saveAvoidList } from "./avoidLists";
import { savePay } from "./paySave";
import { notePayChange, payBehind, payRequest } from "./payRules";
import { readPay, readProfile } from "./profile";
import { changeInput, rememberInput } from "./remember";
import { ownPageOnly } from "./ownPage";
import { createClosedCheck } from "./closedCheck";
import { createPostingChecks } from "./postingChecks";
import { addJobLine, createRuns } from "./runs";
import { jobSearchDir, loadSnapshot, needsFolder } from "./snapshot";
import { localLink } from "./localLink";
import { createWork } from "./work";

/** Every document answer: a PDF only ever shows as one, and only JobSleuth's own page may embed it. */
const DOCUMENT_HEADERS = { "X-Content-Type-Options": "nosniff", "Cross-Origin-Resource-Policy": "same-origin", "Cache-Control": "no-store" };
const NOT_A_KIND = "That isn't a kind of document.";
/** Documents open only from the owner's own folder; demo data and a snapshot named without one have none. */
const NO_FOLDER =
  "Documents open only from your own job-search folder. JobSleuth is showing demo data or a snapshot without one: set JOB_SEARCH_DIR to your AI Job Search folder, then start JobSleuth again.";

/** Pay's offer, or Not now, when the rules no longer write any pay from before the latest save. */
const NOTHING_BEHIND = "Your rules already use your pay.";

/** What a check for closed jobs may not be given: it reads only the snapshot's own posting links. */
const NAMED_POSTINGS = ["url", "posting", "link", "jobs"];

// The API. Every route the UI calls lives under /api. /health answers once the app can serve. A run, a check for
// closed jobs and a posting check share `work`, so only one of them goes at a time.
export function createApp(
  db: Database,
  work = createWork(),
  runs = createRuns(db, work),
  checks = createClosedCheck(db, work),
  postingChecks = createPostingChecks(db, work),
): Hono {
  const app = new Hono();
  app.use("/api/*", ownPageOnly);
  app.get("/health", (c) => c.text("ok"));
  // The snapshot with hidden jobs taken out and listed in `hidden` (src/server/hiddenJobs.ts).
  const answerSnapshot = (c: Context) => {
    const answer = snapshotAnswer(db);
    return "problem" in answer ? c.json(answer, 500) : c.json(answer);
  };
  app.get("/api/snapshot", answerSnapshot);
  // Hides a match from Job matches, for a reason the owner may give, and Put back. Each answers the snapshot as GET
  // does, so the page shows what the server now has. ownPageOnly keeps other websites out, as for every change.
  app.post("/api/hidden", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { job?: unknown; reason?: unknown } | null;
    if (typeof body?.job !== "string") return c.json({ problem: "Name a match to hide." }, 400);
    if (!isHideReason(body.reason) || !HIDE_REASONS[body.reason].byOwner) return c.json({ problem: "That isn't a reason to hide a match." }, 400);
    const answer = loadSnapshot();
    if ("problem" in answer) return c.json(answer, 500);
    const job = body.job;
    if (!answer.snapshot.jobs.some(({ id }) => id === job)) return c.json({ problem: "That match isn't in the snapshot." }, 404);
    hideJob(db, job, body.reason);
    return answerSnapshot(c);
  });
  app.delete("/api/hidden/:job", (c) =>
    putBackJob(db, c.req.param("job")) ? answerSnapshot(c) : c.json({ problem: "That job isn't hidden." }, 404),
  );
  // What didn't work, saved on a job already hidden for a reason that asks it (HIDE_REASONS' asksWhy): the choices
  // checked, each one the form offers and each once, in order, the owner's own words, or both. The job stays hidden
  // whatever is said, and whether anything is.
  app.put("/api/hidden/:job/why", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { choices?: unknown; words?: unknown } | null;
    const choices = body?.choices ?? [];
    if (!Array.isArray(choices)) return c.json({ problem: "Pick what didn't work from the choices." }, 400);
    if (!choices.every(isOfferedWhy)) return c.json({ problem: "That isn't one of the choices." }, 400);
    if (new Set(choices).size !== choices.length) return c.json({ problem: "Each choice can be checked only once." }, 400);
    // No words is left out or null, as HideWhy has it; anything else must be text.
    if (body?.words != null && typeof body.words !== "string") return c.json({ problem: "Say it in your own words, as text." }, 400);
    const words = body?.words?.trim() || null;
    if (words !== null && words.length > WHY_WORDS_MAX) return c.json({ problem: `That's more than ${WHY_WORDS_MAX} characters.` }, 400);
    if (choices.length === 0 && words === null) return c.json({ problem: "Pick what didn't work, or say it in your own words." }, 400);
    return noteWhy(db, c.req.param("job"), { choices, words }) ? answerSnapshot(c) : c.json({ problem: "That job isn't hidden as Not for me." }, 404);
  });
  // One page load. Only an open of the user's own, usable snapshot counts toward the bet; demo opens record nothing.
  // A failed write throws to Hono's default error handler, which logs it and answers 500; the page ignores the answer.
  app.post("/api/opened", (c) => {
    const answer = loadSnapshot();
    if (!("problem" in answer) && answer.source === "own") recordEvent(db, "opened");
    return c.body(null, 204);
  });
  // One application's CV or cover letter, opened in a new tab: the PDF for the browser's own viewer, or one plain
  // sentence saying why not. The browser names the application and kind; src/server/documents.ts finds and checks the file.
  app.get("/api/applications/:id/:kind", (c) => {
    const kind = c.req.param("kind");
    if (!isDocumentKind(kind)) return documentProblem(c, 404, NOT_A_KIND);
    const folder = jobSearchDir();
    if (folder === null) return documentProblem(c, 409, NO_FOLDER);
    const answer = loadSnapshot();
    if ("problem" in answer) return documentProblem(c, 500, `${answer.problem} (${answer.path})`);
    return documentAnswer(c, findDocument(answer.snapshot, c.req.param("id"), kind, folder));
  });
  // The CV or cover letter a finished Apply run drafted, as saved with the run, checked again as it opens.
  app.get("/api/runs/:id/:kind", (c) => {
    const kind = c.req.param("kind");
    if (!isDocumentKind(kind)) return documentProblem(c, 404, NOT_A_KIND);
    const folder = jobSearchDir();
    if (folder === null) return documentProblem(c, 409, NO_FOLDER);
    const path = runDocument(db, c.req.param("id"), kind);
    if (path === undefined) return documentProblem(c, 404, NOT_IN_HISTORY);
    if (path === null) return documentProblem(c, 404, `This run drafted no ${DOCUMENT_KINDS[kind].label}.`);
    return documentAnswer(c, checkDocument(path, kind, folder));
  });
  // The owner's job types, for Find jobs' focus box: read now, from the one file jobTypes.ts reads, and never written.
  app.get("/api/job-types", (c) => c.json({ types: readJobTypes(jobSearchDir()) } satisfies JobTypesAnswer));
  // My profile: what the job search uses now, read from the folder each time (profile.ts), and the pay the rules still
  // write from before the latest pay save (payRules.ts). Pay and the two avoid lists are changed here.
  const profileNow = (folder: string) => {
    const profile = readProfile(folder);
    return { profile, payBehind: payBehind(db, folder, profile.pay) };
  };
  app.get("/api/profile", (c) => {
    const folder = jobSearchDir();
    return c.json({ unavailable: needsFolder(), ...(folder ? profileNow(folder) : { profile: null, payBehind: null }) } satisfies ProfileAnswer);
  });
  // A save into the job-search folder from My profile, once its body is checked. Every answer that got as far as the
  // folder carries the profile as it is now, so the page shows what the file holds. All of it is synchronous: no run
  // starts between the check that nothing is going (a run may be changing the same file) and the file being replaced.
  const saveToFolder = (c: Context, again: string, save: (folder: string) => { written: true } | { problem: string; stale?: true }) => {
    const folder = jobSearchDir();
    if (folder === null) return c.json({ problem: needsFolder() }, 400);
    const answer = (saved: boolean, problem: string | null) => ({ unavailable: null, ...profileNow(folder), saved, problem }) satisfies ProfileSaved;
    const busy = work.busy();
    if (busy !== null) return c.json(answer(false, `${busy} ${again}`), 409);
    const saved = save(folder);
    if ("written" in saved) return c.json(answer(true, null));
    return c.json(answer(false, saved.problem), saved.stale ? 409 : 400);
  };
  // Saves pay into pay_targets.json (paySave.ts), then notes the figures it replaced that the rules still write (payRules.ts).
  app.put("/api/profile/pay", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Partial<Record<keyof PaySave, unknown>> | null;
    const fields = [body?.floor, body?.target, body?.optimum, body?.version];
    if (!fields.every((field) => typeof field === "string")) return c.json({ problem: "Send minimum, target and ideal pay as text." }, 400);
    return saveToFolder(c, "Save pay again once it has finished.", (folder) => {
      const saved = savePay(folder, body as PaySave);
      if ("written" in saved) notePayChange(db, folder, saved.before, saved.after);
      return saved;
    });
  });
  // Not now on the offer to update the rules that still write the old pay: it stays, as a quiet note.
  app.put("/api/profile/pay/behind", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { quiet?: unknown } | null;
    if (body?.quiet !== true) return c.json({ problem: "Send quiet: true for Not now." }, 400);
    const folder = jobSearchDir();
    if (folder === null) return c.json({ problem: needsFolder() }, 400);
    const quieted = quietPayBehind(db);
    return c.json({ unavailable: null, ...profileNow(folder), saved: quieted, problem: quieted ? null : NOTHING_BEHIND } satisfies ProfileSaved, quieted ? 200 : 409);
  });
  // Adds an entry to, or removes one from, Companies to skip or Roles and pay to avoid in search-queries.md (avoidLists.ts).
  app.put("/api/profile/avoid", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Partial<Record<keyof AvoidSave, unknown>> | null;
    const list = AVOID_LISTS.find((name) => name === body?.list);
    const add = typeof body?.add === "string";
    const remove = Number.isInteger(body?.remove) && (body!.remove as number) >= 0;
    const one = add ? body?.remove === undefined : remove && body?.add === undefined;
    if (list === undefined || typeof body?.version !== "string" || !one) return c.json({ problem: "Send one list, its version, and one entry to add or remove." }, 400);
    return saveToFolder(c, "Add or remove again once it has finished.", (folder) => saveAvoidList(folder, body as AvoidSave));
  });
  // The one run. Its state is the server's, so the page only ever asks for it. Every refusal is `{ problem }`.
  app.get("/api/run", (c) => c.json(runs.answer()));
  app.post("/api/run", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { type?: unknown; focus?: unknown; job?: unknown; posting?: unknown; text?: unknown; section?: unknown; request?: unknown } | null;
    if (!isRunType(body?.type)) return c.json({ problem: "That isn't a kind of run." }, 400);
    const { name, takes } = RUN_TYPES[body.type];
    // A focus is one line of plain text, kept short; an empty one is none.
    if (body.focus != null && typeof body.focus !== "string") return c.json({ problem: "That isn't a focus." }, 400);
    const focus = cleanLine(body.focus ?? "") || null;
    if (focus !== null && takes !== "focus") return c.json({ problem: `${name} doesn't take a focus.` }, 400);
    if (focus !== null && focus.length > MAX_FOCUS) return c.json({ problem: `The focus can be at most ${MAX_FOCUS} characters.` }, 400);
    let after = focus;
    let input: string | undefined;
    let request: string | undefined;
    if ((body.section != null || body.request != null) && takes !== "request") return c.json({ problem: `${name} doesn't take a request.` }, 400);
    if (body.text != null && takes !== "link") return c.json({ problem: `${name} doesn't take a posting's text.` }, 400);
    if (takes === "request") {
      // A My profile change: one of the sections, and the owner's words as one line of plain text, which reach Claude as
      // data; for Pay, JobSleuth's own words from the figures the rules still write, and never the page's.
      if (body.job != null || body.posting != null || !isProfileSection(body.section)) return c.json({ problem: `${name} takes a section of My profile and your request.` }, 400);
      const pay = body.section === "pay";
      if (pay && body.request != null) return c.json({ problem: "JobSleuth writes Pay's request itself, from your saved pay." }, 400);
      request = typeof body.request === "string" ? cleanLine(body.request) : "";
      if (!pay && request === "") return c.json({ problem: "Say what to change, in your own words." }, 400);
      if (request.length > MAX_REQUEST) return c.json({ problem: `Your request can be at most ${MAX_REQUEST} characters.` }, 400);
      const folder = jobSearchDir();
      if (folder === null) return c.json({ problem: needsFolder() }, 400);
      if (pay) {
        const behind = payBehind(db, folder, readPay(folder));
        if (behind === null) return c.json({ problem: NOTHING_BEHIND }, 400);
        request = payRequest(behind.figures);
      }
      [after, input] = [body.section, changeInput(folder, body.section, request)];
    } else if (takes === "hidden") {
      // Remember: the hidden job by its id alone. The server reads the job, the owner's words and the rules itself.
      if (body.posting != null || typeof body.job !== "string") return c.json({ problem: `${name} takes only a hidden job.` }, 400);
      const started = rememberInput(db, body.job);
      if ("problem" in started) return c.json({ problem: started.problem }, 400);
      [after, input] = [body.job, started.input];
    } else if (takes === "link") {
      // Add a job: a posting link the owner pasted, which only postingLink accepts; and, once a read of its page failed,
      // the posting's text the owner pasted, as one line of plain text after the link, which reaches Claude as data for
      // the posting check. The text is never kept: the run's focus is the link. A link to this computer or the home
      // network (localLink.ts) starts nothing.
      if (body.job != null) return c.json({ problem: `${name} takes a posting link, not a match.` }, 400);
      const posting = body.posting == null || typeof body.posting === "string" ? postingLink(body.posting) : { problem: "That isn't a posting link." };
      if ("problem" in posting) return c.json({ problem: posting.problem }, 400);
      const local = await localLink(posting.url);
      if (local !== null) return c.json({ problem: local }, 400);
      if (body.text != null) {
        const text = typeof body.text === "string" ? cleanLine(body.text) : "";
        if (text === "") return c.json({ problem: "Paste the posting's text." }, 400);
        if (text.length > MAX_PASTED) return c.json({ problem: `The posting's text can be at most ${MAX_PASTED.toLocaleString("en-US")} characters.` }, 400);
        input = addJobLine(posting.url, text);
      }
      after = posting.url;
    } else if ((body.job != null || body.posting != null) && takes !== "posting") {
      return c.json({ problem: `${name} doesn't take a posting.` }, 400);
    }
    if (takes === "posting") {
      const posting = postingFor(body.job, body.posting);
      if ("problem" in posting) return c.json({ problem: posting.problem }, 400);
      after = posting.url;
    }
    const problem = runs.start(body.type, after, input, request);
    return problem === null ? c.json(runs.answer(), 202) : c.json({ problem }, 409);
  });
  // The owner's answer to the change set an ended My profile change run holds: Approve, Change my request or Decline.
  // Approve is when JobSleuth writes the files (profileChange.ts); the run's change says what became of it.
  app.post("/api/run/change", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { run?: unknown; choice?: unknown } | null;
    const choice = CHANGE_CHOICES.find((one) => one === body?.choice);
    if (typeof body?.run !== "string" || choice === undefined) return c.json({ problem: "Name the run and choose Approve, Change my request or Decline." }, 400);
    const problem = runs.answerChange(body.run, choice);
    return problem === null ? c.json(runs.answer()) : c.json({ problem }, 409);
  });
  // The owner's Allow or Deny for a waiting request, or their answers to Claude's waiting question: one line of plain
  // text for each of its questions, which reaches Claude only as the answer. ownPageOnly keeps other websites out, as
  // for every change.
  app.post("/api/run/answer", async (c) => {
    const body = (await c.req.json().catch(() => null)) as { id?: unknown; allow?: unknown; answers?: unknown } | null;
    if (typeof body?.id === "string" && Array.isArray(body.answers)) {
      const answers = body.answers.map((answer) => (typeof answer === "string" ? cleanLine(answer) : ""));
      if (answers.includes("")) return c.json({ problem: "Every question needs an answer." }, 400);
      if (answers.some((answer) => answer.length > MAX_ANSWER)) return c.json({ problem: `An answer can be at most ${MAX_ANSWER} characters.` }, 400);
      const problem = runs.answerQuestion(body.id, answers);
      return problem === null ? c.json(runs.answer()) : c.json({ problem }, 409);
    }
    if (typeof body?.id !== "string" || typeof body.allow !== "boolean") return c.json({ problem: "That isn't an answer." }, 400);
    return runs.answerAsk(body.id, body.allow)
      ? c.json(runs.answer())
      : c.json({ problem: "That request isn't waiting for an answer any more." }, 409);
  });
  // One page of the runs that have ended, newest first, with counts over every saved run (history.ts). A malformed query
  // is refused with `{ problem }`. Attention reads the snapshot's visible jobs; one that can't be read has none, so the
  // history still answers. A failed read goes to Hono's default error handler, which logs it and answers 500.
  app.get("/api/run/history", (c) => {
    const query = historyQuery(new URL(c.req.url).searchParams);
    if ("problem" in query) return c.json(query, 400);
    const shown = snapshotAnswer(db);
    const page = historyPage(runIndex(db), query, "problem" in shown ? [] : shown.snapshot.jobs);
    if ("problem" in page) return c.json(page, 400);
    const { ids, ...rest } = page;
    return c.json({ runs: pastRuns(db, ids), ...rest } satisfies HistoryAnswer);
  });
  // One run that has ended, by its id, wherever it is in the history; `{ run: null }` when it names none.
  app.get("/api/run/history/:id", (c) => c.json({ run: pastRuns(db, [c.req.param("id")])[0] ?? null }));
  // Stop, and End run for a run waiting at a question.
  app.post("/api/run/stop", (c) =>
    runs.stop() ? c.json(runs.answer(), 202) : c.json({ problem: "Nothing is running." }, 409),
  );
  // Check for closed jobs (src/server/closedCheck.ts). The page names nothing to read: the server reads the snapshot's
  // own posting links. Every refusal is `{ problem }`.
  app.get("/api/closed-check", (c) => c.json(checks.answer()));
  app.post("/api/closed-check", async (c) => {
    const body = (await c.req.json().catch(() => null)) as unknown;
    if (typeof body === "object" && body !== null && NAMED_POSTINGS.some((key) => Object.hasOwn(body, key))) {
      return c.json({ problem: "Check for closed jobs reads only the snapshot's own posting links." }, 400);
    }
    const problem = checks.start();
    return problem === null ? c.json(checks.answer(), 202) : c.json({ problem }, 409);
  });
  app.post("/api/closed-check/stop", (c) =>
    checks.stop() ? c.json(checks.answer(), 202) : c.json({ problem: "No check for closed jobs is going." }, 409),
  );
  // Check them now (src/server/postingChecks.ts): the page names the jobs by id, and each must be one the page's view
  // of the snapshot says still needs a check; the server reads the snapshot's own posting link for each, so the page
  // never names a link. Every refusal is `{ problem }`.
  app.get("/api/posting-check", (c) => c.json(postingChecks.answer()));
  app.post("/api/posting-check", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (body && typeof body === "object" && ("url" in body || "posting" in body)) return c.json({ problem: "Name jobs, not links." }, 400);
    const ids = body && typeof body === "object" && Object.keys(body).length === 1 ? body.jobs : null;
    if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string")) return c.json({ problem: "Name the jobs to check." }, 400);
    const view = snapshotAnswer(db);
    if ("problem" in view) return c.json(view, 500);
    const unchecked = new Map(uncheckedJobs(view.snapshot.jobs).map((job) => [job.id, job]));
    const jobs = [...new Set(ids as string[])].map((id) => unchecked.get(id));
    if (jobs.includes(undefined)) return c.json({ problem: "That job isn't in the snapshot or doesn't need a check." }, 400);
    const problem = postingChecks.start(jobs as Job[]);
    return problem === null ? c.json(postingChecks.answer(), 202) : c.json({ problem }, 409);
  });
  return app;
}

/** One plain sentence saying why a document can't be opened. */
const documentProblem = (c: Context, status: 403 | 404 | 409 | 500, problem: string) =>
  c.text(problem, status, { ...DOCUMENT_HEADERS, "Content-Type": "text/plain; charset=utf-8" });

/** A document the guard found, as a PDF for the browser's own viewer; or why not. */
function documentAnswer(c: Context, found: Found): Response {
  if (!found.ok) return documentProblem(c, found.status, found.problem);
  return new Response(Bun.file(found.real), {
    headers: {
      ...DOCUMENT_HEADERS,
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(found.name)}`,
      "Referrer-Policy": "no-referrer",
    },
  });
}

/**
 * The posting address an Apply run is given: a match the browser names by its id, whose link the server looks up in the
 * snapshot itself, and only one postingLink accepts. Or why there is none. A pasted link becomes a match only through
 * Add a job, so its posting is read through the posting check first.
 */
function postingFor(job: unknown, pasted: unknown): { url: string } | { problem: string } {
  if (pasted != null || typeof job !== "string") return { problem: "Review fit and draft takes a match. Add a pasted link with Add a job first." };
  const answer = loadSnapshot();
  if ("problem" in answer) return { problem: answer.problem };
  const found = answer.snapshot.jobs.find(({ id }) => id === job);
  if (!found) return { problem: "That match isn't in the snapshot." };
  const posting = postingLink(found.url);
  return "problem" in posting ? { problem: "This match has no posting link JobSleuth can use." } : posting;
}
