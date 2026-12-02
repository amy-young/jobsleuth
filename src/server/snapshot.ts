import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { LoadedSnapshot, Snapshot } from "../shared/snapshot";

const DEMO_PATH = fileURLToPath(new URL("../../fixtures/demo-snapshot.json", import.meta.url));

/**
 * Reads the snapshot file, read-only. With no path (SNAPSHOT_PATH unset) it reads the bundled demo
 * fixture and the source is `demo`; with a path it reads that file and the source is `own`.
 * Read on every call, so a re-export shows on the next reload.
 */
export function loadSnapshot(path?: string): LoadedSnapshot {
  const source = path ? "own" : "demo";
  const snapshot = JSON.parse(readFileSync(path || DEMO_PATH, "utf8")) as Snapshot;
  return { source, snapshot };
}
