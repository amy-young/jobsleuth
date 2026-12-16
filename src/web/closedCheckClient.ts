import type { ClosedCheckAnswer } from "../shared/closedCheck";
import { ask } from "./runClient";

// The page's side of Check for closed jobs. Each call answers with the check as the server has it, or throws with the
// server's reason, as the run calls do. The page names nothing to read: the server reads the snapshot's own links.

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const fetchClosedCheck = (fetchFn: Fetch = fetch) => ask<ClosedCheckAnswer>(fetchFn, "/api/closed-check");
export const startClosedCheck = (fetchFn: Fetch = fetch) => ask<ClosedCheckAnswer>(fetchFn, "/api/closed-check", { method: "POST" });
export const stopClosedCheck = (fetchFn: Fetch = fetch) => ask<ClosedCheckAnswer>(fetchFn, "/api/closed-check/stop", { method: "POST" });
