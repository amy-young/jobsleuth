import type { LoadedSnapshot } from "../shared/snapshot";
import { rankJobs } from "./rankJobs";

// The job matches screen: the snapshot's jobs ranked by fit. Every snapshot string is React text.
// The frame around it names the screen and says when the data is the demo.
export function JobMatches({ snapshot }: LoadedSnapshot) {
  return (
    <ol style={{ paddingLeft: "1.5rem" }}>
      {rankJobs(snapshot.jobs).map((job) => (
        <li key={job.id} style={{ marginBottom: "1rem" }}>
          <div style={{ fontWeight: 600 }}>{job.title}</div>
          <div>{job.company}</div>
          <div>Fit: {job.score ?? "not scored"}</div>
          <div>Pay: {job.pay ? job.pay.verdict : "not listed"}</div>
        </li>
      ))}
    </ol>
  );
}
