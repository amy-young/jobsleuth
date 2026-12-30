import type { ChangeChoice, HistoryAnswer, HistoryQuery, JobTypesAnswer, PastRun, ProfileSection, RunAnswer, RunType } from "../shared/run";

// The page's side of the run API. Each call answers with the run (or the run history) as the server has it, or
// throws: an error whose message is the server's own reason when it gave one, or says JobSleuth isn't answering, and
// what to do, when it gave none or couldn't be reached. closedCheckClient.ts asks the same way.

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const NOT_ANSWERING = "JobSleuth isn't answering. If it has closed, start it again.";

export async function ask<T = RunAnswer>(fetchFn: Fetch, url: string, init?: RequestInit): Promise<T> {
  const res = await fetchFn(url, init).catch(() => null);
  const body = (await res?.json().catch(() => null)) as (T & { problem?: unknown }) | null;
  if (res?.ok && body) return body;
  throw new Error(typeof body?.problem === "string" ? body.problem : NOT_ANSWERING);
}

export const fetchRun = (fetchFn: Fetch = fetch) => ask(fetchFn, "/api/run");

/**
 * What a run is started with, besides its type: a focus as typed (the server cleans it), the match to apply to, named by
 * its id (the server looks up its posting link), a posting link the owner pasted (the server checks it), for Add a job
 * with the posting's text the owner pasted once its page couldn't be read (the server cleans it), or a My profile
 * section and the owner's request to change it (the server cleans it), or Pay, whose request the server writes.
 */
export type RunStart = { focus?: string | null } | { job: string } | { posting: string; text?: string } | { section: Exclude<ProfileSection, "pay">; request: string } | { section: "pay" };

/** Starts a run of this type, with what it takes, or nothing. */
export const startRun = (type: RunType, what: RunStart = {}, fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, ...what }) });

export const answerAsk = (id: string, allow: boolean, fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, allow }) });

/** The owner's answers to Claude's waiting question, one for each of its questions. */
export const answerQuestion = (id: string, answers: string[], fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, answers }) });

/** The owner's answer to the change set an ended My profile change run holds. */
export const answerChange = (run: string, choice: ChangeChoice, fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run/change", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ run, choice }) });

/** Stops the run, or ends one waiting at a question. */
export const stopRun = (fetchFn: Fetch = fetch) => ask(fetchFn, "/api/run/stop", { method: "POST" });

const FIRST_PAGE: HistoryQuery = { type: "any", show: "all", before: null };

/** One page of the runs that have ended, newest first, with the counts over every saved run. Defaults are left out of the address. */
export function fetchHistory(query: Partial<HistoryQuery> = {}, fetchFn: Fetch = fetch): Promise<HistoryAnswer> {
  const { type, show, before } = { ...FIRST_PAGE, ...query };
  const params = new URLSearchParams();
  if (type !== FIRST_PAGE.type) params.set("type", type);
  if (show !== FIRST_PAGE.show) params.set("show", show);
  if (before !== null) params.set("before", before);
  const search = params.toString();
  return ask<HistoryAnswer>(fetchFn, `/api/run/history${search ? `?${search}` : ""}`);
}

/** One run that has ended, by its id; null when the history has no such run. */
export const fetchPastRun = async (id: string, fetchFn: Fetch = fetch) =>
  (await ask<{ run: PastRun | null }>(fetchFn, `/api/run/history/${encodeURIComponent(id)}`)).run;

/** The owner's job types, in priority order, as the server reads them now. */
export const fetchJobTypes = async (fetchFn: Fetch = fetch) => (await ask<JobTypesAnswer>(fetchFn, "/api/job-types")).types;
