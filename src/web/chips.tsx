import type { ReactNode } from "react";
import type { Job, Snapshot, Url } from "../shared/snapshot";
import type { FitLabel } from "./fit";
import { locationChip, placeText } from "./location";
import { type ChipTone, payChip } from "./pay";
import { safeLink } from "../shared/safeLink";

// The markup of each chip, of the place line and of a posting link, shared by the screens that show them.
// The words and tones come from pay.ts, location.ts and fit.ts; every snapshot string is React text.

/** What a job without a fit score is called, on its chip and wherever else its score would show. */
export const NOT_SCORED = "Not scored";

/** The tag on the card of a job the owner added themselves from a posting link (`addedBy` "candidate"). */
export const ADDED_BY_ME = "Added by me";

/** The tag on the card and details of a skipped or expired folder job (`folderStatus`): what it is, and that it isn't a match. */
export const FOLDER_STATUS: Record<NonNullable<Job["folderStatus"]>, string> = {
  skipped: "Skipped · not a match",
  expired: "Expired · not a match",
};

export function ScoreChip({ score }: { score: number | null }) {
  return score === null ? <span className="score none">{NOT_SCORED}</span> : <span className="score">{score} fit</span>;
}

/** A match card's fit label: the decorative icon, hidden from screen readers, and the words. */
export function FitChip({ label }: { label: FitLabel }) {
  return (
    <span className={`fitlabel ${label.tone}`}>
      <span aria-hidden="true">{label.icon}</span> {label.text}
    </span>
  );
}

export function PayChip({ pay, targets }: { pay: Job["pay"]; targets: Snapshot["targets"] }) {
  const chip = payChip(pay, targets);
  return <span className={`paychip ${chip.tone}`}>{chip.label ? `${chip.text} · ${chip.label}` : chip.text}</span>;
}

/** The location chip's icon beside its words: a check mark when the location fits, an alert circle when flagged, none when not checked. */
export function FlagIcon({ tone }: { tone: ChipTone }) {
  if (tone !== "good" && tone !== "check") return null;
  return (
    <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {tone === "good" ? <path d="M5 12.5l4.5 4.5L19 7.5" /> : <><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5M12 16.5v.01" /></>}
    </svg>
  );
}

/** The pin, the job's location and its location chip: the work arrangement and fit, as an icon and words. */
export function PlaceLine({
  job,
}: {
  job: Pick<Job, "location" | "locationVerdict" | "locationFlag" | "workArrangement" | "officeDays" | "ruledOut">;
}) {
  const chip = locationChip(job);
  return (
    <span className="place">
      <span>
        <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z" />
          <circle cx="12" cy="9.5" r="2.5" />
        </svg>
        {placeText(job.location)}
      </span>
      <span className={`flag ${chip.tone}`}>
        <FlagIcon tone={chip.tone} />
        {chip.text}
      </span>
    </span>
  );
}

/**
 * A posting's URL: a link when safeLink allows it, otherwise the URL as text, or a note that there is none.
 * The only attribute that takes a snapshot string is the href, and only from safeLink.
 */
export function PostingLink({ url }: { url: Url | null }) {
  const href = safeLink(url);
  return href ? (
    <a href={href} target="_blank" rel="noopener noreferrer">
      View posting
    </a>
  ) : url ? (
    <>Posting link ({NOT_A_WEB_ADDRESS}): {url}</>
  ) : (
    "No posting link"
  );
}

/** What a URL that safeLink refuses is called beside it, so it never passes for a link. */
export const NOT_A_WEB_ADDRESS = "not a web address";

/**
 * Any other snapshot URL (research sources, benefit pages): a link that opens in a new tab when safeLink allows it,
 * labelled by the children or else the URL itself; otherwise the label and the URL as text, marked as not a web
 * address. The only attribute that takes a snapshot string is the href, and only from safeLink.
 */
export function ExternalLink({ url, children }: { url: Url; children?: ReactNode }) {
  const href = safeLink(url);
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children ?? url}
      </a>
    );
  }
  return children === undefined ? (
    <>
      {url} ({NOT_A_WEB_ADDRESS})
    </>
  ) : (
    <>
      {children} ({NOT_A_WEB_ADDRESS}: {url})
    </>
  );
}
