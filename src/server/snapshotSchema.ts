import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type SchemaNode = {
  type?: string | string[];
  $ref?: string;
  enum?: unknown[];
  minimum?: number;
  maximum?: number;
  format?: string;
  required?: string[];
  properties?: Record<string, SchemaNode>;
  items?: SchemaNode;
  additionalProperties?: boolean | SchemaNode;
};

/** The snapshot schema: it owns which snapshot shapes are valid, so the check below reads it rather than repeating it. */
const SCHEMA: SchemaNode & { $defs: Record<string, SchemaNode> } = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../schema/snapshot.schema.json", import.meta.url)), "utf8"),
);

/** The JSON type of a parsed value, by JSON Schema's names. */
function jsonType(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

/** How many characters of a snapshot value an issue shows, so a long value can't flood the message. */
const SHOWN_MAX = 60;

/**
 * A value as JSON text (strings quoted, newlines and quotes escaped), capped at SHOWN_MAX characters of JSON text with
 * an ellipsis. The cut falls between escapes, never inside one, so a cut value can show up to five characters fewer
 * than SHOWN_MAX rather than half an escape. A cut string keeps its closing quote after the ellipsis (`"abc…"`), so the
 * message shows where the value ends; neither the ellipsis nor the closing quote counts toward the cap.
 * Control characters JSON leaves raw (such as U+0085), invisible format characters and line or paragraph separators
 * (such as U+202E, which turns the rest of the message backwards) are written as `\uXXXX` too, so they show as text
 * instead of acting on the message around them. Every load-failure message quotes snapshot values, and keys the schema
 * does not name, through this: the schema issues and their locations, and the unsupported schema version.
 */
export function shown(value: unknown): string {
  const json = (JSON.stringify(value) ?? String(value)).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (char) =>
    Array.from({ length: char.length }, (_, i) => `\\u${char.charCodeAt(i).toString(16).padStart(4, "0")}`).join(""),
  );
  if (Array.from(json).length <= SHOWN_MAX) return json;
  // Cut between units, never inside one: a unit is a whole escape (\uXXXX, or \ and one character) or one code point.
  let kept = "";
  let width = 0;
  for (const unit of json.match(/\\u[0-9a-f]{4}|\\.|[\s\S]/gu) ?? []) {
    width += Array.from(unit).length;
    if (width > SHOWN_MAX) break;
    kept += unit;
  }
  const cut = `${kept}…`;
  return typeof value === "string" ? `${cut}"` : cut;
}

function hasType(value: unknown, type: string): boolean {
  return type === "integer" ? Number.isInteger(value) : jsonType(value) === type;
}

/** Whether a YYYY-MM-DD string is a real calendar day, read as UTC so no time zone can shift it. */
function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

function resolve(node: SchemaNode): SchemaNode {
  while (node.$ref?.startsWith("#/$defs/")) node = SCHEMA.$defs[node.$ref.slice("#/$defs/".length)] ?? {};
  return node;
}

const child = (at: string, key: string) => (at ? `${at}.${key}` : key);

function walk(value: unknown, node: SchemaNode, at: string, issues: string[]): void {
  node = resolve(node);
  if (node.type !== undefined) {
    const types = [node.type].flat();
    if (!types.some((type) => hasType(value, type))) {
      issues.push(`${at || "the snapshot"} is the wrong type (expected ${types.join(" or ")}, got ${jsonType(value)})`);
      return;
    }
  }
  if (node.enum && !node.enum.includes(value)) {
    issues.push(`${at} is not one of the allowed values (expected ${node.enum.map(shown).join(" or ")}, got ${shown(value)})`);
  }
  if (node.minimum !== undefined && typeof value === "number" && value < node.minimum) {
    issues.push(`${at} is below the minimum of ${node.minimum}`);
  }
  if (node.maximum !== undefined && typeof value === "number" && value > node.maximum) {
    issues.push(`${at} is above the maximum of ${node.maximum}`);
  }
  if (node.format === "date" && typeof value === "string" && !isCalendarDate(value)) issues.push(`${at} is not a calendar date`);

  if (Array.isArray(value)) {
    if (node.items) value.forEach((entry, i) => walk(entry, node.items!, `${at}[${i}]`, issues));
  } else if (typeof value === "object" && value !== null) {
    for (const name of node.required ?? []) if (!(name in value)) issues.push(`${child(at, name)} is missing`);
    for (const [key, entry] of Object.entries(value)) {
      // A key the schema does not name is checked only against a schema for extra keys; `additionalProperties: false`
      // is not enforced, so fields a newer 1.x exporter adds still load.
      const named = node.properties?.[key];
      const schema = named ?? (typeof node.additionalProperties === "object" ? node.additionalProperties : undefined);
      // A key the schema names is part of the location's grammar; any other key is the person's own text, quoted through shown().
      if (schema) walk(entry, schema, named ? child(at, key) : `${at}[${shown(key)}]`, issues);
    }
  }
}

/**
 * Where a parsed snapshot breaks its schema's shape, in file order: wrong types, missing required fields, values outside
 * an enum (naming the value found, capped, and the values allowed), numbers below a minimum or above a maximum, and
 * `format: "date"` strings that are not calendar days. Each issue names its location (`jobs[0]`, `closingSoon.items[1].deadline`, `today`), with a
 * key the schema does not name quoted through shown() (`stats.bySector["Health care"]`).
 * URL, id and version patterns are not checked, and unknown fields are allowed.
 */
export function snapshotIssues(data: object): string[] {
  const issues: string[] = [];
  walk(data, SCHEMA, "", issues);
  return issues;
}
