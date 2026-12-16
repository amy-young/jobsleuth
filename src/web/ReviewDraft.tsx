import type { Application } from "../shared/snapshot";
import { REVIEW_DRAFT, reviewDraftLabel } from "./applicationText";
import { applicationHref } from "./screens";

/**
 * Review draft, on a match whose application is a draft: opens Applications at that application by setting the route
 * (applicationHref), where its card takes focus. Named with the application's company and role (reviewDraftLabel).
 */
export function ReviewDraft({ app }: { app: Application }) {
  return (
    <button
      type="button"
      className="secondary"
      aria-label={reviewDraftLabel(app)}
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
