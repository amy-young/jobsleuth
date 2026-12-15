import { type ReactNode, useId } from "react";
import { uncheckedBody, uncheckedHeading } from "./uncheckedText";

/**
 * The notice that some job postings still need the hidden-text check (uncheckedPostings counts them): a bold heading
 * with the count, then why it matters. A note, not a live region: on Job matches it is part of the page, and a finished
 * run's announcement says it once. `children` is the place for an action beneath it (Check them now, on Job matches);
 * without one, no empty holder is drawn. Nothing when none need a check and no action is given; with one, the box holds
 * only the action, so the ending of a check that cleared them all stays until it is closed. Only numbers and fixed
 * words, as React text.
 */
export function UncheckedPostings({ count, children }: { count: number; children?: ReactNode }) {
  const id = useId();
  if (count === 0 && !children) return null;
  return (
    <div className="notice unchecked" role="note" aria-labelledby={count > 0 ? id : undefined}>
      {count > 0 && (
        <>
          <p id={id}>
            <strong>{uncheckedHeading(count)}</strong>
          </p>
          <p>{uncheckedBody(count)}</p>
        </>
      )}
      {children && <div className="uncheckedactions">{children}</div>}
    </div>
  );
}
