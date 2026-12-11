import { type ReactNode, useEffect, useState } from "react";
import type { SnapshotAnswer } from "../shared/snapshot";
import { Applications } from "./Applications";
import { fetchSnapshot } from "./fetchSnapshot";
import { appFiltersFrom } from "./filterAndSortApplications";
import { matchFiltersFrom } from "./filterAndSortJobs";
import { Frame } from "./Frame";
import { JobMatches } from "./JobMatches";
import { Overview } from "./Overview";
import { Reports } from "./Reports";
import { reportsBoxFrom } from "./reportText";
import { Research } from "./Research";
import { RunProvider } from "./RunContext";
import { type ScreenKey, useHashScreen } from "./screens";
import { FILTER_KEYS, useSessionState } from "./sessionState";
import { SnapshotNotices } from "./SnapshotNotices";
import { SnapshotProblem } from "./SnapshotProblem";

type State =
  | { status: "loading" }
  | { status: "loaded"; data: SnapshotAnswer }
  | { status: "error"; message: string };

/**
 * The screen for what GET /api/snapshot answered: the given screen of a loaded snapshot, or why the snapshot cannot be
 * used. It holds each screen's search and sort (the match list's search, toggle and sort, the applications' search
 * and sort, and the reports' question box; the overview and research have none), so they survive a visit to another screen: App renders
 * it in the same place whatever the screen, so it stays mounted while the screen changes, by the nav or the browser's back and forward
 * buttons. Each screen's filters are also kept in sessionStorage, so they survive a reload of this tab; a stored value
 * that is not valid falls back to the default, field by field.
 * `now` is the time the snapshot's age is judged at; tests pass a fixed one.
 */
export function SnapshotScreen({
  now = new Date(),
  screen = "jobs",
  ...answer
}: SnapshotAnswer & { now?: Date; screen?: ScreenKey }) {
  const [matchFilters, setMatchFilters] = useSessionState(FILTER_KEYS.jobs, matchFiltersFrom);
  const [appFilters, setAppFilters] = useSessionState(FILTER_KEYS.applications, appFiltersFrom);
  const [reportsBox, setReportsBox] = useSessionState(FILTER_KEYS.reports, reportsBoxFrom);
  if ("problem" in answer) {
    return (
      <Frame>
        <SnapshotProblem {...answer} />
      </Frame>
    );
  }
  // Every ScreenKey has a case, so a screen added to SCREENS without a body here is a type error, not the match list.
  let body: ReactNode;
  switch (screen) {
    case "overview":
      body = <Overview snapshot={answer.snapshot} />;
      break;
    case "jobs":
      body = <JobMatches {...answer} filters={matchFilters} onFiltersChange={setMatchFilters} />;
      break;
    case "applications":
      body = <Applications snapshot={answer.snapshot} filters={appFilters} onFiltersChange={setAppFilters} />;
      break;
    case "research":
      body = <Research snapshot={answer.snapshot} />;
      break;
    case "reports":
      body = <Reports snapshot={answer.snapshot} box={reportsBox} onBoxChange={setReportsBox} />;
      break;
    default:
      body = screen satisfies never;
  }
  return (
    <Frame heading={{ screen, today: answer.snapshot.today, source: answer.source }}>
      <SnapshotNotices {...answer} now={now} />
      {body}
    </Frame>
  );
}

// The page: follows the run whatever else happens, fetches the snapshot, routes between its screens by the URL's hash and renders whatever the server answered.
export function App() {
  const screen = useHashScreen();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    fetchSnapshot()
      .then((data) => setState({ status: "loaded", data }))
      .catch((err: unknown) => setState({ status: "error", message: String(err) }));
  }, []);

  let page: ReactNode;
  if (state.status === "loading") page = <Frame><p>Loading…</p></Frame>;
  else if (state.status === "error") page = <Frame><p role="alert">Could not load the snapshot: {state.message}</p></Frame>;
  else page = <SnapshotScreen {...state.data} screen={screen} />;
  return <RunProvider>{page}</RunProvider>;
}
