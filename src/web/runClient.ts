import type { JobTypesAnswer, PastRun, RunAnswer, RunType } from "../shared/run";

// The page's side of the run API. Each call answers with the run (or the run history) as the server has it, or
// throws: an error whose message is the server's own reason when it gave one, or says JobSleuth isn't answering, and
// what to do, when it gave none or couldn't be reached.

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

const NOT_ANSWERING = "JobSleuth isn't answering. If it has closed, start it again.";

async function ask<T = RunAnswer>(fetchFn: Fetch, url: string, init?: RequestInit): Promise<T> {
  const res = await fetchFn(url, init).catch(() => null);
  const body = (await res?.json().catch(() => null)) as (T & { problem?: unknown }) | null;
  if (res?.ok && body) return body;
  throw new Error(typeof body?.problem === "string" ? body.problem : NOT_ANSWERING);
}

export const fetchRun = (fetchFn: Fetch = fetch) => ask(fetchFn, "/api/run");

/**
 * What a run is started with, besides its type: a focus as typed (the server cleans it), the match to apply to, named by
 * its id (the server looks up its posting link), or a posting link the owner pasted (the server checks it).
 */
export type RunStart = { focus?: string | null } | { job: string } | { posting: string };

/** Starts a run of this type, with what it takes, or nothing. */
export const startRun = (type: RunType, what: RunStart = {}, fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, ...what }) });

export const answerAsk = (id: string, allow: boolean, fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, allow }) });

/** The owner's answers to Claude's waiting question, one for each of its questions. */
export const answerQuestion = (id: string, answers: string[], fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, answers }) });

/** Check them now: JobSleuth's own check of these jobs' postings, named by id; the server looks up their links. */
export const checkPostings = (jobs: string[], fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/posting-checks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobs }) });

/** Stops the run, or ends one waiting at a question. */
export const stopRun = (fetchFn: Fetch = fetch) => ask(fetchFn, "/api/run/stop", { method: "POST" });

/** The runs that have ended, newest first. */
export const fetchHistory = async (fetchFn: Fetch = fetch) => (await ask<{ runs: PastRun[] }>(fetchFn, "/api/run/history")).runs;

/** The owner's job types, in priority order, as the server reads them now. */
export const fetchJobTypes = async (fetchFn: Fetch = fetch) => (await ask<JobTypesAnswer>(fetchFn, "/api/job-types")).types;
