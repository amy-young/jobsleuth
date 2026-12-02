import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { LoadedSnapshot, Snapshot } from "../shared/snapshot";

const DEMO_PATH = fileURLToPath(new URL("../../fixtures/demo-snapshot.json", import.meta.url));

/**
 * Reads the snapshot file, read-only: the file SNAPSHOT_PATH names (source `own`), or the bundled
 * demo fixture when it is unset (source `demo`). Read on every call, so a re-export shows on the next reload.
 */
export function loadSnapshot(): LoadedSnapshot {
  const path = process.env.SNAPSHOT_PATH;
  const source = path ? "own" : "demo";
  const snapshot = JSON.parse(readFileSync(path || DEMO_PATH, "utf8")) as Snapshot;
  return { source, snapshot };
}
