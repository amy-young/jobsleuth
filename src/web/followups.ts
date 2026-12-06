import type { Application, Followup } from "../shared/snapshot";
import { findApplication } from "./findApplication";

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
  return followups
    .map((followup, index) => ({ followup, application: findApplication(applications, followup.applicationId), index }))
    .sort(
      (a, b) =>
        Number(b.followup.due) - Number(a.followup.due) ||
        b.followup.daysQuiet - a.followup.daysQuiet ||
        a.index - b.index,
    )
    .map(({ followup, application }) => ({ followup, application }));
}
