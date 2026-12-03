import { useEffect, useState } from "react";
import type { SnapshotAnswer } from "../shared/snapshot";
import { fetchSnapshot } from "./fetchSnapshot";
import { Frame } from "./Frame";
import { JobMatches } from "./JobMatches";
import { SnapshotProblem } from "./SnapshotProblem";

type State =
  | { status: "loading" }
  | { status: "loaded"; data: SnapshotAnswer }
  | { status: "error"; message: string };

/** The screen for what GET /api/snapshot answered: the job matches, or why the snapshot cannot be used. */
export function SnapshotScreen(answer: SnapshotAnswer) {
  if ("problem" in answer) {
    return (
      <Frame>
        <SnapshotProblem {...answer} />
      </Frame>
    );
  }
  return (
    <Frame heading={{ screen: "Job matches", generatedAt: answer.snapshot.generatedAt, source: answer.source }}>
      <JobMatches {...answer} />
    </Frame>
  );
}

// The first screen: fetches the snapshot and renders whatever the server answered.
export function App() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    fetchSnapshot()
      .then((data) => setState({ status: "loaded", data }))
      .catch((err: unknown) => setState({ status: "error", message: String(err) }));
  }, []);

  if (state.status === "loading") return <Frame><p>Loading…</p></Frame>;
  if (state.status === "error") return <Frame><p role="alert">Could not load the snapshot: {state.message}</p></Frame>;
  return <SnapshotScreen {...state.data} />;
}
