import { useEffect, useState } from "react";
import type { SnapshotAnswer } from "../shared/snapshot";
import { Applications } from "./Applications";
import { fetchSnapshot } from "./fetchSnapshot";
import { type MatchFilters, NO_FILTERS } from "./filterAndSortJobs";
import { Frame } from "./Frame";
import { JobMatches } from "./JobMatches";
import { type ScreenKey, useHashScreen } from "./screens";
import { SnapshotNotices } from "./SnapshotNotices";
import { SnapshotProblem } from "./SnapshotProblem";

type State =
  | { status: "loading" }
  | { status: "loaded"; data: SnapshotAnswer }
  | { status: "error"; message: string };

/**
 * The screen for what GET /api/snapshot answered: the given screen of a loaded snapshot, or why the snapshot cannot be
 * used. It holds the match list's search, toggle and sort, so they survive a visit to another screen: App renders it in
 * the same place whatever the screen, so it stays mounted while the screen changes.
 * `now` is the time the snapshot's age is judged at; tests pass a fixed one.
 */
export function SnapshotScreen({
  now = new Date(),
  screen = "jobs",
  ...answer
}: SnapshotAnswer & { now?: Date; screen?: ScreenKey }) {
  const [matchFilters, setMatchFilters] = useState<MatchFilters>(NO_FILTERS);
  if ("problem" in answer) {
    return (
      <Frame>
        <SnapshotProblem {...answer} />
      </Frame>
    );
  }
  return (
    <Frame heading={{ screen, today: answer.snapshot.today, source: answer.source }}>
      <SnapshotNotices {...answer} now={now} />
      {screen === "applications" ? (
        <Applications snapshot={answer.snapshot} />
      ) : (
        <JobMatches {...answer} filters={matchFilters} onFiltersChange={setMatchFilters} />
      )}
    </Frame>
  );
}

// The page: fetches the snapshot, routes between its screens by the URL's hash and renders whatever the server answered.
export function App() {
  const screen = useHashScreen();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    fetchSnapshot()
      .then((data) => setState({ status: "loaded", data }))
      .catch((err: unknown) => setState({ status: "error", message: String(err) }));
  }, []);

  if (state.status === "loading") return <Frame><p>Loading…</p></Frame>;
  if (state.status === "error") return <Frame><p role="alert">Could not load the snapshot: {state.message}</p></Frame>;
  return <SnapshotScreen {...state.data} screen={screen} />;
}
