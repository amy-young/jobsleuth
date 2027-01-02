import { isMatch, type Snapshot } from "../shared/snapshot";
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
  /** How many jobs Job matches lists under All, for "View all N": every visible job, scored match or not. */
  matches: number;
  /** The first three Top matches, in Top match order, with the match list's own ranks. */
  cards: RankedJob[];
  /** The three highest fit scores, worked out apart from the cards: fit alone, as the Top fit score tile. */
  bars: RankedJob[];
}

const TOP_ONLY = { ...NO_FILTERS, topOnly: true };

/** What the top fit score tile shows when no match has a score. */
const NO_SCORE = "–";

export function overviewFrom(s: Snapshot): OverviewData {
  // The cards are what the match list shows under Top matches, with the same ranks and order. The bars and the tile are
  // the match list's own fit order, scored matches only (isMatch, so an added job a rule ruled out is never the top score): rankJobs puts every job that isn't a match after the matches and keeps snapshot order for
  // equal scores.
  const cards = filterAndSortJobs(s, TOP_ONLY).slice(0, 3);
  const bars = filterAndSortJobs(s, NO_FILTERS).filter(({ job }) => isMatch(job)).slice(0, 3);
  const top = bars[0]?.job;
  return {
    tiles: [
      { tone: "violet", label: "Scored matches", value: String(s.jobs.filter(isMatch).length), caption: "Passed search criteria" },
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

/** What the Top matches say when there are fewer than three; null when there are three. */
export function cardsNote({ cards }: OverviewData): string | null {
  if (cards.length === 0) return noMatchesText(TOP_ONLY);
  if (cards.length === 1) return "Only 1 job is a Top match in this snapshot.";
  return cards.length < 3 ? `Only ${cards.length} jobs are Top matches in this snapshot.` : null;
}

/** What the fit score bars say when fewer than three matches have a score; null when three do. */
export function barsNote({ bars }: OverviewData): string | null {
  if (bars.length === 0) return "No scored matches in this snapshot.";
  return bars.length < 3 ? `Only ${matchCount(bars.length, "scored ")} in this snapshot.` : null;
}

export const viewAllText = (n: number) => `View all ${n}`;
