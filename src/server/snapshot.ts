import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Snapshot, SnapshotAnswer } from "../shared/snapshot";

const DEMO_PATH = fileURLToPath(new URL("../../fixtures/demo-snapshot.json", import.meta.url));

type SchemaNode = { type?: string | string[]; $ref?: string };

/** The snapshot schema: it owns which top-level fields are required and their types, so both are read from here. */
const SCHEMA: { required: string[]; properties: Record<string, SchemaNode>; $defs: Record<string, SchemaNode> } = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../schema/snapshot.schema.json", import.meta.url)), "utf8"),
);
const REQUIRED = SCHEMA.required;

/** The JSON types the schema allows for a top-level field, following a `#/$defs/` ref; empty when it names none. */
function expectedTypes(field: string): string[] {
  let node = SCHEMA.properties[field] ?? {};
  if (node.$ref?.startsWith("#/$defs/")) node = SCHEMA.$defs[node.$ref.slice("#/$defs/".length)] ?? {};
  return node.type === undefined ? [] : [node.type].flat();
}

/** The JSON type of a parsed value, by JSON Schema's names. */
function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function hasType(value: unknown, type: string): boolean {
  return type === "integer" ? Number.isInteger(value) : jsonType(value) === type;
}

/**
 * Reads the snapshot file, read-only: the file SNAPSHOT_PATH names (source `own`), or the bundled
 * demo fixture when it is unset (source `demo`). Read on every call, so a re-export shows on the next reload.
 * A snapshot that cannot be used (missing, unreadable, not JSON, a schemaVersion major other than 1, or
 * missing required fields, or a required field of the wrong type) is answered as a problem naming why and the path, never thrown.
 */
export function loadSnapshot(): SnapshotAnswer {
  const path = process.env.SNAPSHOT_PATH || DEMO_PATH;
  const source = process.env.SNAPSHOT_PATH ? "own" : "demo";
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
    return problem(`Snapshot schema version ${version} is not supported; this app reads version 1.x.`);
  }

  const missing = REQUIRED.filter((field) => !(field in data));
  if (missing.length > 0) return problem(`Snapshot file is missing required fields: ${missing.join(", ")}.`);

  const fields = data as Record<string, unknown>;
  const wrong = REQUIRED.filter((field) => {
    const types = expectedTypes(field);
    return types.length > 0 && !types.some((type) => hasType(fields[field], type));
  });
  if (wrong.length > 0) {
    const named = wrong.map((field) => `${field} (expected ${expectedTypes(field).join(" or ")}, got ${jsonType(fields[field])})`);
    return problem(`Snapshot file has fields of the wrong type: ${named.join(", ")}.`);
  }

  return { source, snapshot: data as Snapshot };
}
