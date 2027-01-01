import { type PostingFinding, type Snapshot, waitingToScore } from "../shared/snapshot";
import { MatchCards } from "./MatchCards";
import {
  ASK_HEADING,
  ASK_LINK,
  ASK_TEXT,
  barsNote,
  cardsNote,
  OVERVIEW_SUBTITLE,
  overviewFrom,
  TOP_FIT_SCORES,
  TOP_MATCHES,
  type TileTone,
  viewAllText,
} from "./overviewText";
import { screenHref } from "./screens";

/** How full a bar in Top fit scores is, in percent, on a fixed 0–100 scale: empty when the job is not scored. */
function fitWidth(score: number | null): number {
  return score === null ? 0 : Math.min(100, Math.max(0, score));
}

/** Each tile's icon, drawn in the tile's text colour. */
const ICONS: Record<TileTone, string> = {
  violet: "M4 6h16M4 12h16M4 18h10",
  mint: "M4 19V9m6 10V5m6 14v-7m4 7H2",
  amber: "M5 4h10l4 4v12H5zM14 4v5h5M8 13h8M8 17h5",
  blue: "M4 20V8l8-4 8 4v12M9 20v-6h6v6M2 20h20",
};

// The overview: where the search stands at a glance. Four stat tiles, the top three fit scores as bars on a 0–100
// scale, the first three Top matches as the match list's own cards (MatchCards, with the same details dialog) and a link
// to the reports. Every number and name comes from the snapshot through overviewFrom; every snapshot string is React
// text. The links go to the app's own hash routes (screenHref), never to a snapshot URL, so safeLink has no part here.
export function Overview({ snapshot, postingChecks = [] }: { snapshot: Snapshot; postingChecks?: PostingFinding[] }) {
  const o = overviewFrom(snapshot);
  const bars = barsNote(o);
  const cards = cardsNote(o);
  return (
    <>
      <p className="lead">{OVERVIEW_SUBTITLE}</p>
      <ul className="metrics">
        {o.tiles.map((t) => (
          <li key={t.tone} className="metric">
            <span className="label">
              <span className={`tile ${t.tone}`} aria-hidden="true">
                <svg className="ico" viewBox="0 0 24 24" focusable="false">
                  <path d={ICONS[t.tone]} />
                </svg>
              </span>
              {t.label}
            </span>
            <strong>{t.value}</strong>
            <span className="sub">{t.caption}</span>
          </li>
        ))}
      </ul>
      <section className="box">
        <h2>{TOP_FIT_SCORES}</h2>
        {bars && (
          <p className="notice" role="status">
            {bars}
          </p>
        )}
        {o.bars.length > 0 && (
          <ol className="bars">
            {o.bars.map(({ job }) => (
              <li key={job.id} className="barrow">
                <span className="barlabel">
                  {job.company} — {job.title}
                </span>
                <span className="track" aria-hidden="true">
                  <i style={{ width: `${fitWidth(job.score)}%` }} />
                </span>
                <b>{job.score}</b>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section>
        <div className="sectionhead">
          <h2>{TOP_MATCHES}</h2>
          <a className="link" href={screenHref("jobs")}>
            {viewAllText(o.matches)}
          </a>
        </div>
        {cards && (
          <p className="notice" role="status">
            {cards}
          </p>
        )}
        <MatchCards ranked={o.cards} jobs={snapshot.jobs} applications={snapshot.applications} targets={snapshot.targets} today={snapshot.today} waiting={waitingToScore(snapshot)} findings={postingChecks} />
      </section>
      <section className="box ask">
        <h2>{ASK_HEADING}</h2>
        <p>{ASK_TEXT}</p>
        <a className="link" href={screenHref("reports")}>
          {ASK_LINK}
        </a>
      </section>
    </>
  );
}
