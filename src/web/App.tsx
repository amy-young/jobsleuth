import { useEffect, useState } from "react";
import type { SnapshotAnswer } from "../shared/snapshot";
import { fetchSnapshot } from "./fetchSnapshot";
import { JobMatches } from "./JobMatches";
import { SnapshotProblem } from "./SnapshotProblem";

type State =
  | { status: "loading" }
  | { status: "loaded"; data: SnapshotAnswer }
  | { status: "error"; message: string };

/** The screen for what GET /api/snapshot answered: the job matches, or why the snapshot cannot be used. */
export function SnapshotScreen(answer: SnapshotAnswer) {
  return "problem" in answer ? <SnapshotProblem {...answer} /> : <JobMatches {...answer} />;
}

// The first screen: fetches the snapshot and renders whatever the server answered.
export function App() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    fetchSnapshot()
      .then((data) => setState({ status: "loaded", data }))
      .catch((err: unknown) => setState({ status: "error", message: String(err) }));
  }, []);

  if (state.status === "loading") return <p>Loading…</p>;
  if (state.status === "error") return <p role="alert">Could not load the snapshot: {state.message}</p>;
  return <SnapshotScreen {...state.data} />;
}
