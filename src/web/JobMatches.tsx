import type { LoadedSnapshot } from "../shared/snapshot";
import { locationChip, placeText } from "./location";
import { payChip } from "./pay";
import { rankJobs } from "./rankJobs";

/** How full the fit bar is, in percent: empty when the job is not scored. */
export function fitWidth(score: number | null): number {
  return score === null ? 0 : Math.min(100, Math.max(0, score));
}

// The job matches screen: the snapshot's jobs ranked by fit, one card each, with the location line and its chip
// under the title. Every snapshot string is React text.
// The frame around it names the screen and says when the data is the demo.
// Cards are not clickable yet: details come in Phase 3.
export function JobMatches({ snapshot }: LoadedSnapshot) {
  return (
    <ol className="grid">
      {rankJobs(snapshot.jobs).map((job, i) => {
        const pay = payChip(job.pay, snapshot.targets);
        const loc = locationChip(job);
        return (
          <li key={job.id} className="job">
            <div className="cardtop">
              <span className="company">
                <span className="rank">#{i + 1}</span> {job.company}
              </span>
              {job.score === null ? (
                <span className="score none">Not scored</span>
              ) : (
                <span className="score">{job.score} fit</span>
              )}
            </div>
            <h3>{job.title}</h3>
            <div className="place">
              <span>
                <svg className="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z" />
                  <circle cx="12" cy="9.5" r="2.5" />
                </svg>
                {placeText(job.location)}
              </span>
              <span className={`flag ${loc.tone}`}>{loc.text}</span>
            </div>
            <div className="track" aria-hidden="true">
              <i style={{ width: `${fitWidth(job.score)}%` }} />
            </div>
            <span className={`paychip ${pay.tone}`}>
              {pay.label ? `${pay.text} · ${pay.label}` : pay.text}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
