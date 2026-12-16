import type { PostingCheckAnswer } from "../shared/postingCheck";
import { ask } from "./runClient";

// The page's side of Check them now. Each call answers with the check as the server has it, or throws with the
// server's reason, as the run calls do. The page names the jobs by id; the server reads the snapshot's own links.

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const fetchPostingCheck = (fetchFn: Fetch = fetch) => ask<PostingCheckAnswer>(fetchFn, "/api/posting-check");
export const startPostingCheck = (jobs: string[], fetchFn: Fetch = fetch) =>
  ask<PostingCheckAnswer>(fetchFn, "/api/posting-check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jobs }) });
