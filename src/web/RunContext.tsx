import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { type ChangeChoice, isGoing, type Run, type RunAnswer, type RunType } from "../shared/run";
import { answerAsk, answerChange, answerQuestion, fetchRun, type RunStart, startRun, stopRun } from "./runClient";
import { heard, keepAsking, missed, NOTHING_HEARD, onPage, refreshedRun } from "./runFollow";
import { announcement } from "./runText";
import { useSessionState } from "./sessionState";

/** The run as this page knows it, and what can be done about it. */
export interface RunState {
  /** Null until the server has answered, or turned out to have closed. */
  answer: RunAnswer | null;
  /** The run the panel shows: the server's, until the owner closes it. */
  shown: Run | null;
  /** Starts a run, with what it takes (a focus, a match or a posting link) or nothing; resolves to why it was refused, or null. */
  start: (type: RunType, what?: RunStart) => Promise<string | null>;
  /** Stops the run, or ends one waiting at a question; resolves to why that couldn't be done, or null. */
  stop: () => Promise<string | null>;
  /** Allows or denies a waiting request; resolves to why the answer wasn't taken, or null. */
  reply: (id: string, allow: boolean) => Promise<string | null>;
  /** Answers Claude's waiting question, one answer for each of its questions; resolves to why it wasn't taken, or null. */
  answerQuestion: (id: string, answers: string[]) => Promise<string | null>;
  /** Answers the change set an ended My profile change run holds; resolves to why it wasn't taken, or null. */
  answerChange: (run: string, choice: ChangeChoice) => Promise<string | null>;
  /** Closes the panel of a run that has ended. */
  dismiss: () => void;
  /** How many times a run this page watched has refreshed the snapshot; each change means fetch it again. */
  snapshotRefreshes: number;
}

export const RunContext = createContext<RunState>({
  answer: null,
  shown: null,
  start: async () => null,
  stop: async () => null,
  reply: async () => null,
  answerQuestion: async () => null,
  answerChange: async () => null,
  dismiss: () => {},
  snapshotRefreshes: 0,
});

export const useRun = () => useContext(RunContext);

const POLL_MS = 1_000;

// Holds what the server says about the run, for the panel, the run controls and the snapshot. It wraps the whole app,
// so it stays mounted whatever the screen, and asks again every second while there is something to wait for, and
// whenever the page is looked at.
export function RunProvider({ children }: { children: ReactNode }) {
  const [followed, setFollowed] = useState(NOTHING_HEARD);
  const [dismissed, setDismissed] = useSessionState<string | null>("jobsleuth.run.dismissed", (value) =>
    typeof value === "string" ? value : null,
  );

  // Answers can arrive out of order; one to an earlier question than the last one heard is old news.
  const asked = useRef(0);
  const latest = useRef(0);
  const hear = useCallback(async (question: Promise<RunAnswer>) => {
    const turn = ++asked.current;
    const next = await question;
    if (turn < latest.current) return;
    latest.current = turn;
    setFollowed((before) => heard(before, next, new Date()));
  }, []);
  const refresh = useCallback(() => hear(fetchRun()).catch(() => setFollowed(missed)), [hear]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const asking = keepAsking(followed);
  useEffect(() => {
    if (!asking) return;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [asking, refresh]);

  const start = async (type: RunType, what: RunStart = {}) => {
    try {
      await hear(startRun(type, what));
      return null;
    } catch (err) {
      void refresh();
      return (err as Error).message;
    }
  };
  /** Sends something the owner decided; resolves to why the server didn't take it, or null. */
  const send = async (request: Promise<RunAnswer>) => {
    try {
      await hear(request);
      return null;
    } catch (err) {
      void refresh();
      return (err as Error).message;
    }
  };
  const reply = (id: string, allow: boolean) => send(answerAsk(id, allow));
  const answerQuestionOf = (id: string, answers: string[]) => send(answerQuestion(id, answers));
  const answerChangeOf = (run: string, choice: ChangeChoice) => send(answerChange(run, choice));
  const stop = () => send(stopRun());
  const answer = onPage(followed);
  const run = answer?.run ?? null;

  // The run is followed here already, so this is where the page learns that new data has arrived.
  const fetchedFor = useRef<string | null>(null);
  const [snapshotRefreshes, setSnapshotRefreshes] = useState(0);
  useEffect(() => {
    if (!refreshedRun(fetchedFor.current, run)) return;
    fetchedFor.current = run!.id;
    setSnapshotRefreshes((n) => n + 1);
  }, [run]);
  // A run closed while JobSleuth seemed to have gone shows again if it turns out to be going after all.
  const shown = run && run.id === dismissed && !isGoing(run) ? null : run;

  return (
    <RunContext.Provider value={{ answer, shown, start, stop, reply, answerQuestion: answerQuestionOf, answerChange: answerChangeOf, dismiss: () => setDismissed(run?.id ?? null), snapshotRefreshes }}>
      {children}
      <div className="sr-only" role="status">
        {announcement(shown)}
      </div>
    </RunContext.Provider>
  );
}
