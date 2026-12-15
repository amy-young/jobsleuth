import type { ClosedCheck } from "../shared/closedCheck";

// The words of Check for closed jobs on Job matches (ClosedCheck). Only numbers, fixed words and a site's host name.

export const CHECK_FOR_CLOSED = "Check for closed jobs";
export const STOP_CHECK = "Stop";
/** Always under the button. */
export const CHECK_CAVEAT = "Some sites only show that a job has closed when you're signed in, so this can miss a few.";

/** While a check goes: "Checking 12 of 40…". */
export const checkProgress = ({ done, total }: ClosedCheck) => `Checking ${done} of ${total}…`;

/**
 * How a check ended: what it moved to Hidden jobs, how many it couldn't check, how many are on sites that don't say
 * whether a job has closed, and each site that asked it to slow down. A stopped check says first how far it got.
 */
export function checkEnding({ done, total, closed, unchecked, silent, slowed, stopped }: ClosedCheck): string {
  const sentences = [
    ...(stopped ? [`Stopped after ${done} of ${total}.`] : []),
    closed === 0
      ? "No closed jobs found."
      : closed === 1
        ? "1 job has closed and was moved to Hidden jobs."
        : `${closed} jobs have closed and were moved to Hidden jobs.`,
    ...(unchecked.length > 0 ? [`${unchecked.length} couldn't be checked.`] : []),
    ...(silent.length === 0
      ? []
      : [silent.length === 1 ? "1 is on a site that doesn't say whether a job has closed." : `${silent.length} are on sites that don't say whether a job has closed.`]),
    ...slowed.map(({ site, jobs }) =>
      `${site} asked us to slow down, so ${jobs.length} of its jobs ${jobs.length === 1 ? "wasn't" : "weren't"} checked.`,
    ),
  ];
  return sentences.join(" ");
}

/** The button under the ending that shows the jobs it names. */
export const SHOW_CHECK_JOBS = "Show these jobs";

/** The jobs an ended check names, by group, each with its heading; a group with none is left out. */
export function checkJobGroups({ unchecked, silent, slowed }: ClosedCheck): { heading: string; jobs: string[] }[] {
  return [
    { heading: "Couldn't be checked", jobs: unchecked },
    { heading: "On sites that don't say whether a job has closed", jobs: silent },
    ...slowed.map(({ site, jobs }) => ({ heading: `Not checked because ${site} asked us to slow down`, jobs })),
  ].filter(({ jobs }) => jobs.length > 0);
}

/** What the status line says: the progress while a check goes, its ending once it has; nothing before the first. */
export const checkStatus = (check: ClosedCheck | null) => (check === null ? "" : check.status === "ended" ? checkEnding(check) : checkProgress(check));
