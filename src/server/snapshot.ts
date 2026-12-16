import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Snapshot, SnapshotAnswer, SnapshotSource, StaleAfter } from "../shared/snapshot";
import { RUN_TYPES } from "../shared/run";
import { EXPORTER } from "./claudeCommand";
import { shown, snapshotIssues } from "./snapshotSchema";

const DEMO_PATH = fileURLToPath(new URL("../../fixtures/demo-snapshot.json", import.meta.url));

/** Where AI Job Search's exporter (`tools/export_snapshot.py`) writes the snapshot, inside the job-search folder. */
export const EXPORTED_SNAPSHOT = "reports/jobsleuth-snapshot.json";

/** The job-search folder, JOB_SEARCH_DIR made absolute, or null when it is unset (demo data, and no runs). Read on every call. */
export function jobSearchDir(): string | null {
  return process.env.JOB_SEARCH_DIR ? resolve(process.env.JOB_SEARCH_DIR) : null;
}

/** Why runs and the check for closed jobs can't be used: JOB_SEARCH_DIR is unset. Null when it is set. */
export const needsFolder = () => (jobSearchDir() ? null : "Set JOB_SEARCH_DIR to your AI Job Search folder to use this.");

/**
 * The snapshot file the screens read: the one SNAPSHOT_PATH names; else, when JOB_SEARCH_DIR is set, the one the
 * exporter writes there (`exported`); else the bundled demo. Read on every call.
 */
export function snapshotPath(): { path: string; source: SnapshotSource; exported: boolean } {
  if (process.env.SNAPSHOT_PATH) return { path: process.env.SNAPSHOT_PATH, source: "own", exported: false };
  const folder = jobSearchDir();
  if (folder) return { path: join(folder, EXPORTED_SNAPSHOT), source: "own", exported: true };
  return { path: DEMO_PATH, source: "demo", exported: false };
}

/** How to get a usable exported snapshot, said after why the one there can't be read. */
export const EXPORT_HINT = `${RUN_TYPES.scrape.name} or ${RUN_TYPES.rank.name} exports a new one when it finishes, or run python ${EXPORTER} in your job-search folder, then reload.`;

/** How many schema problems the message names, so a file of a thousand bad entries still gives a readable one. */
const MAX_ISSUES = 5;

/** The out-of-date threshold, in days, when STALE_AFTER_DAYS is unset or invalid. */
const DEFAULT_STALE_AFTER_DAYS = 14;

/**
 * The out-of-date threshold from STALE_AFTER_DAYS: a whole number of days, 1 or more, with outer spaces ignored.
 * Unset gives the default. Anything else (0, negative, a decimal, text, empty) gives the default and keeps the raw value.
 */
export function parseStaleAfterDays(raw: string | undefined): StaleAfter {
  if (raw === undefined) return { days: DEFAULT_STALE_AFTER_DAYS, invalid: null };
  const trimmed = raw.trim();
  const days = Number(trimmed);
  if (/^\d+$/.test(trimmed) && Number.isSafeInteger(days) && days >= 1) return { days, invalid: null };
  return { days: DEFAULT_STALE_AFTER_DAYS, invalid: raw };
}

/**
 * Reads the snapshot file the screens read (`snapshotPath`), so a re-export shows on the next request. When that is the
 * exported file, which is missing until the first export, a problem also says how to get one.
 */
export function loadSnapshot(): SnapshotAnswer {
  const { path, source, exported } = snapshotPath();
  const answer = readSnapshot(path, source);
  return "problem" in answer && exported ? { ...answer, problem: `${answer.problem} ${EXPORT_HINT}` } : answer;
}

/**
 * Reads a snapshot file, read-only. A snapshot that cannot be used (missing, unreadable, not JSON, a schemaVersion
 * major other than 1, or not matching its schema's shape anywhere in the file) is answered as a problem naming why and
 * the path, never thrown.
 * The shape check covers types, required fields, allowed values, minimums and calendar dates, and names where each
 * problem is (such as `jobs[0]`); it does not check URL or id formats, and it allows unknown extra fields.
 * A usable snapshot comes with the out-of-date threshold from STALE_AFTER_DAYS, also read on every call.
 */
export function readSnapshot(path: string, source: SnapshotSource): SnapshotAnswer {
  const problem = (problem: string) => ({ problem, path });

  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return problem("Snapshot file not found.");
    return problem(`Snapshot file could not be read (${code ?? (err as Error).message}).`);
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return problem(`Snapshot file is not valid JSON: ${(err as Error).message}`);
  }
  if (typeof data !== "object" || data === null) {
    return problem("Snapshot file does not hold a snapshot object.");
  }

  // The version comes first: a file from another major version likely lacks 1.x fields too, and its version is the reason.
  // A version that is present but not a "1.x" string (such as 2 or null) is a version problem; an absent one is a missing field.
  const version = (data as { schemaVersion?: unknown }).schemaVersion;
  if ("schemaVersion" in data && (typeof version !== "string" || version.split(".")[0] !== "1")) {
    return problem(`Snapshot schema version ${shown(version)} is not supported; this app reads version 1.x.`);
  }

  const issues = snapshotIssues(data);
  if (issues.length > 0) {
    const more = issues.length > MAX_ISSUES ? `; and ${issues.length - MAX_ISSUES} more` : "";
    return problem(`Snapshot file does not match its schema: ${issues.slice(0, MAX_ISSUES).join("; ")}${more}.`);
  }

  return { source, snapshot: data as Snapshot, staleAfter: parseStaleAfterDays(process.env.STALE_AFTER_DAYS) };
}
