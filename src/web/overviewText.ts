import type { Snapshot } from "../shared/snapshot";
import { NOT_SCORED } from "./chips";
import { filterAndSortJobs, NO_FILTERS, noMatchesText, type RankedJob } from "./filterAndSortJobs";

// What the overview screen shows, worked out from the snapshot alone, and its fixed wording. Overview.tsx renders it.

export const OVERVIEW_SUBTITLE = "Where your search stands, from this snapshot.";
export const TOP_FIT_SCORES = "Top fit scores";
export const TOP_MATCHES = "Top matches";
export const ASK_HEADING = "Ask your job search";
export const ASK_TEXT = "Compare benefits, rank pay against your targets or search your snapshot.";
export const ASK_LINK = "Open Reports";

/** The accent tile beside a stat's label: the reference's tile classes. */
export type TileTone = "violet" | "mint" | "amber" | "blue";

/** One stat tile: its label, its number and the caption under the number. */
export interface Tile {
  tone: TileTone;
  label: string;
  value: string;
  caption: string;
}

export interface OverviewData {
  tiles: Tile[];
  /** The number of matches in the snapshot, for "View all N". */
  matches: number;
  /** The top three matches by fit, with the match list's own ranks. */
  cards: RankedJob[];
  /** Those of the cards that have a score: the top three scored matches. */
  bars: RankedJob[];
}

/** What the top fit score tile shows when no match has a score. */
const NO_SCORE = "–";

export function overviewFrom(s: Snapshot): OverviewData {
  // The match list's own fit order: the cards are its first three, with the same ranks. rankJobs puts unscored jobs
  // last and keeps snapshot order for equal scores, so the scored cards are exactly the three highest-scoring matches.
  const cards = filterAndSortJobs(s.jobs, NO_FILTERS).slice(0, 3);
  const bars = cards.filter(({ job }) => job.score !== null);
  const top = bars[0]?.job;
  return {
    tiles: [
      { tone: "violet", label: "Ranked matches", value: String(s.jobs.length), caption: "Passed search criteria" },
      {
        tone: "mint",
        label: "Top fit score",
        value: top ? String(top.score) : NO_SCORE,
        caption: top ? top.company : NOT_SCORED,
      },
      // buckets is an open map of counts: a snapshot without a Drafted count has none counted.
      { tone: "amber", label: "Drafted applications", value: String(s.stats.buckets.Drafted ?? 0), caption: "Awaiting submission" },
      { tone: "blue", label: "Researched companies", value: String(s.research.length), caption: "Benefits on file" },
    ],
    matches: s.jobs.length,
    cards,
    bars,
  };
}

const matchCount = (n: number, kind: string) => `${n} ${kind}${n === 1 ? "match" : "matches"}`;

/** What the top matches say when there are fewer than three; null when there are three. */
export function cardsNote({ cards }: OverviewData): string | null {
  if (cards.length === 0) return noMatchesText(NO_FILTERS);
  return cards.length < 3 ? `Only ${matchCount(cards.length, "")} in this snapshot.` : null;
}

/** What the fit score bars say when fewer than three matches have a score; null when three do. */
export function barsNote({ bars }: OverviewData): string | null {
  if (bars.length === 0) return "No scored matches in this snapshot.";
  return bars.length < 3 ? `Only ${matchCount(bars.length, "scored ")} in this snapshot.` : null;
}

export const viewAllText = (n: number) => `View all ${n}`;
