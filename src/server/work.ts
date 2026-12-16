// One thing at a time: a run (runs.ts), a check for closed jobs (closedCheck.ts) and a posting check (postingChecks.ts)
// each say here whether they are going, and none starts while another is. The one owner of "something is going".

export interface Work {
  /** Adds a way to tell why nothing else may start now: a sentence, or null when this one isn't going. */
  add(reason: () => string | null): void;
  /** Why nothing else may start now, or null when nothing is going. */
  busy(): string | null;
}

export function createWork(): Work {
  const reasons: (() => string | null)[] = [];
  return {
    add: (reason) => void reasons.push(reason),
    busy: () => {
      for (const reason of reasons) {
        const sentence = reason();
        if (sentence !== null) return sentence;
      }
      return null;
    },
  };
}
