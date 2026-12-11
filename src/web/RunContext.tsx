import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { isGoing, type Run, type RunAnswer, type RunType } from "../shared/run";
import { fetchRun, startRun, stopRun } from "./runClient";
import { announcement } from "./runText";
import { useSessionState } from "./sessionState";

/** The run as this page last heard of it, and what can be done about it. */
export interface RunState {
  /** Null until the server has answered. */
  answer: RunAnswer | null;
  /** The run the panel shows: the server's, until the owner closes it. */
  shown: Run | null;
  /** The server didn't answer last time; `answer` is what it said before that. */
  offline: boolean;
  /** Starts a run; resolves to why it was refused, or null. */
  start: (type: RunType) => Promise<string | null>;
  stop: () => void;
  /** Closes the panel of a run that has ended. */
  dismiss: () => void;
}

export const RunContext = createContext<RunState>({
  answer: null,
  shown: null,
  offline: false,
  start: async () => null,
  stop: () => {},
  dismiss: () => {},
});

export const useRun = () => useContext(RunContext);

const POLL_MS = 1_000;

// Holds what the server says about the run, for the panel and the run buttons. It wraps the whole app, so it stays
// mounted whatever the screen, and asks again every second while a run goes on, and whenever the page is looked at.
export function RunProvider({ children }: { children: ReactNode }) {
  const [answer, setAnswer] = useState<RunAnswer | null>(null);
  const [offline, setOffline] = useState(false);
  const [dismissed, setDismissed] = useSessionState<string | null>("jobsleuth.run.dismissed", (value) =>
    typeof value === "string" ? value : null,
  );

  // Answers can arrive out of order; one to an earlier question than the last one heard is old news.
  const asked = useRef(0);
  const heard = useRef(0);
  const hear = useCallback(async (question: Promise<RunAnswer>) => {
    const turn = ++asked.current;
    const next = await question;
    if (turn < heard.current) return;
    heard.current = turn;
    setAnswer(next);
    setOffline(false);
  }, []);
  const refresh = useCallback(() => hear(fetchRun()).catch(() => setOffline(true)), [hear]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const run = answer?.run ?? null;
  const going = run !== null && isGoing(run);
  useEffect(() => {
    if (!going) return;
    const timer = setInterval(refresh, POLL_MS);
    return () => clearInterval(timer);
  }, [going, refresh]);

  const start = async (type: RunType) => {
    try {
      await hear(startRun(type));
      return null;
    } catch (err) {
      void refresh();
      return (err as Error).message;
    }
  };
  // A refusal means the run has ended already, which refresh will show.
  const stop = () => void hear(stopRun()).catch(refresh);
  const shown = run?.id === dismissed ? null : run;

  return (
    <RunContext.Provider value={{ answer, shown, offline, start, stop, dismiss: () => setDismissed(run?.id ?? null) }}>
      {children}
      <div className="sr-only" role="status">
        {announcement(shown)}
      </div>
    </RunContext.Provider>
  );
}
