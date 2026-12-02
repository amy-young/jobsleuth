import type { LoadedSnapshot } from "../shared/snapshot";
import { rankJobs } from "./rankJobs";

// The job matches screen: the snapshot's jobs ranked by fit. Every snapshot string is React text.
export function JobMatches({ source, snapshot }: LoadedSnapshot) {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 640, margin: "2rem auto", padding: "0 1rem" }}>
      <h1>Job matches</h1>
      {source === "demo" && <p><strong>Demo data</strong></p>}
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
    </main>
  );
}
