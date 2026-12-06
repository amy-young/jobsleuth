import type { Application } from "../shared/snapshot";

// How the applications screen words an application. The screen renders these as React text.

/** The application's stage: its bucket, with the tracker's status after it when the status says something more. */
export function stageText(app: Application): string {
  const status = app.status.trim();
  return status === "" || status.toLowerCase() === app.bucket.toLowerCase() ? app.bucket : `${app.bucket} · ${status}`;
}

/** What the application's date is: a draft has not been applied to yet. */
export function dateLabel(app: Application): string {
  return app.bucket === "Drafted" ? "Drafted" : "Applied";
}

/**
 * The tracker's own fit score, worded so it never reads like a match card's score chip ("84 fit").
 * The two scores come from different places and are not reconciled.
 */
export function trackerFitText(fit: number | null): string {
  return fit === null ? "No tracker fit" : `Tracker fit ${fit}`;
}

export const NO_APPLICATIONS = "No applications in this snapshot.";
