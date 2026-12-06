import type { Application, Followup } from "../shared/snapshot";

export interface ListedFollowup {
  followup: Followup;
  /** The application the follow-up's applicationId names, or null when the snapshot has none with that id. */
  application: Application | null;
}

/**
 * Every follow-up with its application: due ones first, then the longest quiet, then snapshot order.
 * The order and the due mark come from the snapshot's fields only, never from the viewer's clock.
 */
export function listFollowups(followups: Followup[], applications: Application[]): ListedFollowup[] {
  // When two applications share an id, the first one in the snapshot is the one a follow-up names.
  const byId = new Map<string, Application>();
  for (const app of applications) if (!byId.has(app.id)) byId.set(app.id, app);
  return followups
    .map((followup, index) => ({ followup, application: byId.get(followup.applicationId) ?? null, index }))
    .sort(
      (a, b) =>
        Number(b.followup.due) - Number(a.followup.due) ||
        b.followup.daysQuiet - a.followup.daysQuiet ||
        a.index - b.index,
    )
    .map(({ followup, application }) => ({ followup, application }));
}
