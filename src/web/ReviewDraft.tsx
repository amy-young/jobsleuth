import type { Application } from "../shared/snapshot";
import { REVIEW_DRAFT, reviewDraftLabel } from "./applicationText";
import { applicationHref } from "./screens";

/**
 * Review draft, on a match whose application is a draft: opens Applications at that application by setting the route
 * (applicationHref), where its card takes focus. Named with the application's company and role (reviewDraftLabel), and,
 * on an Activity row, `from`: the run it is on.
 */
export function ReviewDraft({ app, from }: { app: Application; from?: string }) {
  return (
    <button
      type="button"
      className="secondary"
      aria-label={reviewDraftLabel(app, from)}
      // As Not for me beside it: pressing it leaves focus where it is, so a card's score hint doesn't close under the
      // pointer and lose the click.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        location.hash = applicationHref(app.id);
      }}
    >
      {REVIEW_DRAFT}
    </button>
  );
}
