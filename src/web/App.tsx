import { useEffect, useState } from "react";
import type { LoadedSnapshot } from "../shared/snapshot";
import { JobMatches } from "./JobMatches";

type State =
  | { status: "loading" }
  | { status: "loaded"; data: LoadedSnapshot }
  | { status: "error"; message: string };

// The first screen: renders the job matches from what GET /api/snapshot returned.
export function App() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    fetch("/api/snapshot")
      .then(async (res) => {
        if (!res.ok) throw new Error(`GET /api/snapshot answered ${res.status}`);
        setState({ status: "loaded", data: (await res.json()) as LoadedSnapshot });
      })
      .catch((err: unknown) => setState({ status: "error", message: String(err) }));
  }, []);

  if (state.status === "loading") return <p>Loading…</p>;
  if (state.status === "error") return <p role="alert">Could not load the snapshot: {state.message}</p>;
  return <JobMatches {...state.data} />;
}
