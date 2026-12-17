import { useId } from "react";
import type { Refusal, Run } from "../shared/run";
import { disallowedHeading, disallowedSteps, disallowedText, reasonText, SHOW_STEPS } from "./runText";

// The quiet block once a run has ended, in the run panel: how many steps Claude tried that
// JobSleuth doesn't allow (leaving out any the owner denied on a card), that there is nothing to do, and a closed list
// of each step with its reason. Nothing when there are none. Every command and reason is React text.
export function DisallowedSteps({ run }: { run: Pick<Run, "refused" | "status"> }) {
  const id = useId();
  const steps = disallowedSteps(run.refused);
  if (steps.length === 0) return null;
  return (
    <div className="quietsteps" role="group" aria-labelledby={id}>
      <p id={id}>
        <strong>{disallowedHeading(steps.length)}</strong>
      </p>
      <p>{disallowedText(steps.length, run.status)}</p>
      <details>
        <summary>{SHOW_STEPS}</summary>
        <RefusedSteps steps={steps} focusable />
      </details>
    </div>
  );
}

/**
 * The list of those steps, each with its reason on a pill: in the run panel's block, and in Activity's Technical
 * details. Focusable only where it scrolls inside itself (the run panel), so a keyboard can scroll it.
 */
export function RefusedSteps({ steps, focusable }: { steps: Refusal[]; focusable: boolean }) {
  return (
    <ul className="refusals" aria-label="Steps JobSleuth doesn't allow" tabIndex={focusable ? 0 : undefined}>
      {steps.map(({ what, reason }, i) => (
        <li key={i}>
          <span className="pill">{reasonText(reason)}</span> {what}
        </li>
      ))}
    </ul>
  );
}
