import { type ReactNode, useCallback, useEffect, useState } from "react";
import type { Id, SnapshotAnswer } from "../shared/snapshot";
import { Applications } from "./Applications";
import { fetchSnapshot } from "./fetchSnapshot";
import { appFiltersFrom } from "./filterAndSortApplications";
import { matchFiltersFrom } from "./filterAndSortJobs";
import { Frame } from "./Frame";
import { JobMatches, useScoredRun } from "./JobMatches";
import { Overview } from "./Overview";
import { Profile } from "./Profile";
import { Reports } from "./Reports";
import { reportsBoxFrom } from "./reportText";
import { Research } from "./Research";
import { RunControls } from "./RunControls";
import { RunHistory } from "./RunHistory";
import { activityFiltersFrom } from "./activity";
import { RunProvider, useRun } from "./RunContext";
import { type ScreenKey, useHashRoute } from "./screens";
import { FILTER_KEYS, useSessionState } from "./sessionState";
import { SnapshotNotices } from "./SnapshotNotices";
import { SnapshotChange } from "./snapshotChange";
import { SnapshotProblem } from "./SnapshotProblem";

export type State =
  | { status: "loading" }
  | { status: "loaded"; data: SnapshotAnswer; refreshProblem: string | null }
  | { status: "error"; message: string };

/** What GET /api/snapshot gave: an answer, or why there was none. */
export type Fetched = { answer: SnapshotAnswer } | { error: string };

/**
 * The page once a fetch of the snapshot is over. New data replaces what is shown. A problem, while a usable snapshot is
 * on screen, keeps that snapshot and says why the new one isn't shown; otherwise the problem is what is shown.
 */
export function afterFetch(state: State, fetched: Fetched): State {
  const problem = "error" in fetched ? fetched.error : "problem" in fetched.answer ? `${fetched.answer.problem} (${fetched.answer.path})` : null;
  if (problem !== null && state.status === "loaded" && !("problem" in state.data)) {
    return { ...state, refreshProblem: `The new results couldn't be loaded, so this shows the earlier data. ${problem} Reload to try again.` };
  }
  if ("error" in fetched) return { status: "error", message: fetched.error };
  return { status: "loaded", data: fetched.answer, refreshProblem: null };
}

/**
 * The screen for what GET /api/snapshot answered: the given screen of a loaded snapshot, or why the snapshot cannot be
 * used, with the run controls, since a run's export is how a missing or broken exported snapshot gets fixed.
 * It holds each screen's search and sort (the match list's search, work style, Show and sort, the applications' search
 * and sort, the reports' question box, and Activity's Show and Type; the overview and research have none), so they survive a visit to another screen: App renders
 * it in the same place whatever the screen, so it stays mounted while the screen changes, by the nav or the browser's back and forward
 * buttons. Each screen's filters are also kept in sessionStorage, so they survive a reload of this tab; a stored value
 * that is not valid falls back to the default, field by field.
 * `application` is the one Applications opens at, when the route names one (Review draft); `run` is the Score jobs run
 * whose jobs Job matches shows, when the route names one (See the N jobs); `job` the one whose details Job matches
 * opens, when the route names one (Open the job, after Add a job).
 * `now` is the time the snapshot's age is judged at; tests pass a fixed one.
 */
export function SnapshotScreen({
  now = new Date(),
  screen = "jobs",
  application = null,
  run = null,
  job = null,
  refreshProblem = null,
  ...answer
}: SnapshotAnswer & { now?: Date; screen?: ScreenKey; application?: Id | null; run?: string | null; job?: Id | null; refreshProblem?: string | null }) {
  const [matchFilters, setMatchFilters] = useSessionState(FILTER_KEYS.jobs, matchFiltersFrom);
  const fromRun = useScoredRun(screen === "jobs" ? run : null);
  const [appFilters, setAppFilters] = useSessionState(FILTER_KEYS.applications, appFiltersFrom);
  const [reportsBox, setReportsBox] = useSessionState(FILTER_KEYS.reports, reportsBoxFrom);
  const [runFilters, setRunFilters] = useSessionState(FILTER_KEYS.runs, activityFiltersFrom);
  if ("problem" in answer) {
    return (
      <Frame>
        <RunControls waiting={null} />
        <SnapshotProblem {...answer} />
      </Frame>
    );
  }
  // Every ScreenKey has a case, so a screen added to SCREENS without a body here is a type error, not the match list.
  let body: ReactNode;
  switch (screen) {
    case "overview":
      body = <Overview snapshot={answer.snapshot} postingChecks={answer.postingChecks} />;
      break;
    case "jobs":
      body = <JobMatches {...answer} filters={matchFilters} onFiltersChange={setMatchFilters} fromRun={fromRun} openJob={job} />;
      break;
    case "applications":
      body = <Applications snapshot={answer.snapshot} filters={appFilters} onFiltersChange={setAppFilters} target={application} />;
      break;
    case "research":
      body = <Research snapshot={answer.snapshot} />;
      break;
    case "reports":
      body = <Reports snapshot={answer.snapshot} box={reportsBox} onBoxChange={setReportsBox} />;
      break;
    case "runs":
      body = <RunHistory snapshot={answer.snapshot} hidden={answer.hidden} postingChecks={answer.postingChecks} filters={runFilters} onFiltersChange={setRunFilters} />;
      break;
    case "profile":
      body = <Profile targets={answer.snapshot.targets} />;
      break;
    default:
      body = screen satisfies never;
  }
  return (
    <Frame heading={{ screen, loaded: answer, now }}>
      {refreshProblem && (
        <p className="notice" role="alert">
          {refreshProblem}
        </p>
      )}
      <SnapshotNotices {...answer} now={now} />
      {body}
    </Frame>
  );
}

// The snapshot's side of the page: fetches it, again each time a run has refreshed it, shows the one a change answered
// with (SnapshotChange), routes between its screens by the URL's hash and renders whatever the server answered. New data arrives in the same SnapshotScreen, so the screen and its
// searches and sorts stay as they were.
function SnapshotPage() {
  const route = useHashRoute();
  const { snapshotRefreshes } = useRun();
  const [state, setState] = useState<State>({ status: "loading" });
  // A snapshot the server answered a change with replaces what is shown, as a fetched one does.
  const change = useCallback((answer: SnapshotAnswer) => setState((before) => afterFetch(before, { answer })), []);

  useEffect(() => {
    fetchSnapshot().then(
      (answer) => setState((before) => afterFetch(before, { answer })),
      (err: unknown) => setState((before) => afterFetch(before, { error: String(err) })),
    );
  }, [snapshotRefreshes]);

  if (state.status === "loading") return <Frame><p>Loading…</p></Frame>;
  if (state.status === "error") return <Frame><p role="alert">Could not load the snapshot: {state.message}</p></Frame>;
  return (
    <SnapshotChange.Provider value={change}>
      <SnapshotScreen {...state.data} {...route} refreshProblem={state.refreshProblem} />
    </SnapshotChange.Provider>
  );
}

// The page: follows the run whatever else happens, and shows the snapshot inside it.
export function App() {
  return (
    <RunProvider>
      <SnapshotPage />
    </RunProvider>
  );
}
