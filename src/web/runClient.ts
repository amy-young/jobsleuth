import type { RunAnswer, RunType } from "../shared/run";

// The page's side of the run API. Each call answers with the run as the server has it, or throws: an error whose
// message is the server's own reason when it gave one.

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

async function ask(fetchFn: Fetch, url: string, init?: RequestInit): Promise<RunAnswer> {
  const res = await fetchFn(url, init);
  const body = (await res.json().catch(() => null)) as (RunAnswer & { problem?: unknown }) | null;
  if (res.ok && body) return body;
  throw new Error(typeof body?.problem === "string" ? body.problem : "JobSleuth isn't answering.");
}

export const fetchRun = (fetchFn: Fetch = fetch) => ask(fetchFn, "/api/run");

/** Starts a run of this type, with the focus as typed (the server cleans it), or none. */
export const startRun = (type: RunType, focus: string | null, fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, focus }) });

export const answerAsk = (id: string, allow: boolean, fetchFn: Fetch = fetch) =>
  ask(fetchFn, "/api/run/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, allow }) });

export const stopRun =(fetchFn: Fetch = fetch) => ask(fetchFn, "/api/run/stop", { method: "POST" });
