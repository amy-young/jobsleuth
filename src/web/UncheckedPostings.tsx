import { type ReactNode, useId } from "react";
import { uncheckedBody, uncheckedHeading } from "./uncheckedText";

/**
 * The notice that some job postings still need the hidden-text check (uncheckedPostings counts them): a bold heading
 * with the count, then why it matters. Nothing when none do. A note, not a live region: on Job matches it is part of the
 * page, and a finished run's announcement says it once. `children` is the place for an action beneath it (the coming
 * Check them now button); without one, no empty holder is drawn. Only numbers and fixed words, as React text.
 */
export function UncheckedPostings({ count, children }: { count: number; children?: ReactNode }) {
  const id = useId();
  if (count === 0) return null;
  return (
    <div className="notice unchecked" role="note" aria-labelledby={id}>
      <p id={id}>
        <strong>{uncheckedHeading(count)}</strong>
      </p>
      <p>{uncheckedBody(count)}</p>
      {children && <div className="uncheckedactions">{children}</div>}
    </div>
  );
}
