import type { SnapshotProblem as Problem } from "../shared/snapshot";

// Shown instead of the job matches when the server cannot use the snapshot: why, and which file.
export function SnapshotProblem({ problem, path }: Problem) {
  return (
    <>
      <h1>Can't show your job search</h1>
      <p role="alert" style={{ overflowWrap: "anywhere" }}>
        {problem}
      </p>
      <p>
        File: <code style={{ overflowWrap: "anywhere" }}>{path}</code>
      </p>
    </>
  );
}
