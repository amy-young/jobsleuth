import type { HideReason, HideWhy } from "../shared/hidden";
import type { LoadedSnapshot } from "../shared/snapshot";

// The page's side of hiding a match and putting it back. Each answers the snapshot as the server now has it, hidden jobs
// left out, or the server's reason it refused; or says JobSleuth isn't answering when it gave none.

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export type HiddenChange = { answer: LoadedSnapshot } | { problem: string };

const NOT_ANSWERING = "JobSleuth isn't answering. If it has closed, start it again.";

async function change(fetchFn: Fetch, url: string, init: RequestInit): Promise<HiddenChange> {
  const res = await fetchFn(url, init).catch(() => null);
  const body = (await res?.json().catch(() => null)) as (LoadedSnapshot & { problem?: unknown }) | null;
  if (res?.ok && body) return { answer: body };
  return { problem: typeof body?.problem === "string" ? body.problem : NOT_ANSWERING };
}

/** Hides this match from Job matches, for this reason. */
export const hideMatch = (job: string, reason: HideReason, fetchFn: Fetch = fetch) =>
  change(fetchFn, "/api/hidden", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ job, reason }) });

/** Puts a hidden match back on Job matches. */
export const putBack = (job: string, fetchFn: Fetch = fetch) => change(fetchFn, `/api/hidden/${encodeURIComponent(job)}`, { method: "DELETE" });

/** Saves what didn't work on a match hidden as Not for me; it stays hidden. */
export const noteWhy = (job: string, why: HideWhy, fetchFn: Fetch = fetch) =>
  change(fetchFn, `/api/hidden/${encodeURIComponent(job)}/why`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(why) });
