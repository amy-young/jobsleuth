import { useEffect, useState } from "react";
import type { LoadedSnapshot } from "../shared/snapshot";
import { fetchSnapshot } from "./fetchSnapshot";
import { JobMatches } from "./JobMatches";

type State =
  | { status: "loading" }
  | { status: "loaded"; data: LoadedSnapshot }
  | { status: "error"; message: string };

// The first screen: renders the job matches from what GET /api/snapshot returned.
export function App() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    fetchSnapshot()
      .then((data) => setState({ status: "loaded", data }))
      .catch((err: unknown) => setState({ status: "error", message: String(err) }));
  }, []);

  if (state.status === "loading") return <p>Loading…</p>;
  if (state.status === "error") return <p role="alert">Could not load the snapshot: {state.message}</p>;
  return <JobMatches {...state.data} />;
}
