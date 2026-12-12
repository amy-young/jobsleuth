import type { AskKind } from "../shared/run";

// Claude Code's streaming JSON output. This is the only file that knows the format: the rest of JobSleuth sees the
// steps, refusals and result it finds. Everything in the stream is untrusted, so nothing here assumes a field is there.

/** What one line of output told us. */
export interface Progress {
  /** The latest step, in plain English. */
  step?: string;
  /** Things Claude was newly refused, with the id of the tool use when there is one. */
  refused?: { id: string; what: string }[];
  /** How Claude says it ended, with its closing words, or its errors when it failed. */
  result?: { failed: boolean; text: string };
  /** A cause Claude Code reported for failing. */
  trouble?: ClaudeTrouble;
}

/**
 * The causes Claude Code reports in its own fields, never read from its words: an assistant message's `error`
 * (`authentication_failed`, `rate_limit`), and a `rate_limit_event` whose `rate_limit_info.status` is `rejected`. They
 * come from the Agent SDK's TypeScript reference and haven't been seen on a real run.
 */
export type ClaudeTrouble = "signedOut" | "limit";
const ERRORS = new Map<string, ClaudeTrouble>([
  ["authentication_failed", "signedOut"],
  ["rate_limit", "limit"],
]);

const MAX_STEP = 200;
const MAX_REFUSAL = 300;

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (typeof value === "object" && value !== null ? (value as Fields) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** The text on one line, cut to at most `max` characters. */
export function capped(value: string, max: number): string {
  const line = value.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

const fileName = (path: unknown) => text(path).split(/[\\/]/).pop() || "a file";
const host = (url: unknown) => URL.parse(text(url))?.host || "a web page";

/** What a tool use is doing, in plain English. */
function stepFor(tool: string, input: Fields): string {
  switch (tool) {
    case "Read":
      return `Reading ${fileName(input.file_path)}`;
    case "Edit":
    case "Write":
      return `Saving ${fileName(input.file_path)}`;
    case "WebFetch":
      return `Opening ${host(input.url)}`;
    case "WebSearch":
      return `Searching the web for “${text(input.query)}”`;
    case "Bash":
      return text(input.description) || "Running a command";
    case "Agent":
      return text(input.description) ? `Handing work to a helper: ${text(input.description)}` : "Handing work to a helper";
    case "Glob":
    case "Grep":
      return "Looking through the folder";
    default:
      return `Using ${tool}`;
  }
}

/** Control and direction-changing characters, shown as escapes so a request can't hide or reorder what it says. */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const visible = (value: string) => value.replace(HIDDEN, (c) => `\\u{${c.codePointAt(0)!.toString(16).padStart(4, "0")}}`);

/**
 * What a tool use wants to do: the exact command, file or address, whole, or the tool and its input. Shared by the
 * owner's Allow / Deny cards and by refusals.
 */
export function wanted(tool: string, input: Fields): { kind: AskKind; what: string } {
  const path = text(input.file_path) || text(input.notebook_path);
  if (tool === "Bash" && text(input.command)) return { kind: "command", what: visible(text(input.command)) };
  if ((tool === "Edit" || tool === "Write" || tool === "NotebookEdit") && path) return { kind: "file", what: visible(path) };
  if (tool === "WebFetch" && text(input.url)) return { kind: "address", what: visible(text(input.url)) };
  if (tool === "Read" && path) return { kind: "other", what: visible(`Read ${path}`) };
  const questions = list(input.questions).map((question) => text(fields(question).question)).filter(Boolean);
  if (tool === "AskUserQuestion" && questions.length) return { kind: "other", what: visible(`Ask “${questions.join("”, “")}”`) };
  const given = Object.keys(input).length ? ` ${JSON.stringify(input)}` : "";
  return { kind: "other", what: visible(`Use ${tool || "a tool"}${given}`) };
}

const VERB: Record<Exclude<AskKind, "other">, string> = { command: "Run", file: "Change", address: "Open" };

/** What a refused tool use wanted to do, on one line. */
export function refusalFor(tool: string, input: Fields): string {
  const { kind, what } = wanted(tool, input);
  return capped(kind === "other" ? what : `${VERB[kind]} ${what}`, MAX_REFUSAL);
}

/** A reader for one run's output, a line at a time. It remembers the tool uses, since a refusal names one only by its id. */
export function claudeReader(): (line: string) => Progress {
  const inputs = new Map<string, Fields>();
  const refusedIds = new Set<string>();

  /** The refusal in words, or nothing when it has been reported already: Claude lists each again at the end. */
  function refusal(value: unknown): { id: string; what: string }[] {
    const { tool_name, tool_use_id, tool_input } = fields(value);
    const id = text(tool_use_id);
    if (id && refusedIds.has(id)) return [];
    refusedIds.add(id);
    return [{ id, what: refusalFor(text(tool_name), inputs.get(id) ?? fields(tool_input)) }];
  }

  return (line) => {
    let message: Fields;
    try {
      message = fields(JSON.parse(line));
    } catch {
      return {}; // not a message
    }
    if (message.type === "assistant") {
      const trouble = ERRORS.get(text(message.error));
      let step: string | undefined;
      for (const block of list(fields(message.message).content).map(fields)) {
        if (block.type === "tool_use") {
          inputs.set(text(block.id), fields(block.input));
          step = stepFor(text(block.name), fields(block.input));
        } else if (block.type === "text") {
          step = text(block.text).trim().split("\n")[0] || step;
        }
      }
      return { ...(step === undefined ? {} : { step: capped(step, MAX_STEP) }), ...(trouble ? { trouble } : {}) };
    }
    if (message.type === "rate_limit_event" && fields(message.rate_limit_info).status === "rejected") return { trouble: "limit" };
    if (message.type === "system" && message.subtype === "permission_denied") return { refused: refusal(message) };
    if (message.type === "result") {
      return {
        refused: list(message.permission_denials).flatMap(refusal),
        // A failed result has `errors` in place of `result`.
        result: { failed: message.is_error !== false, text: text(message.result).trim() || list(message.errors).map(text).filter(Boolean).join(" ") },
      };
    }
    return {};
  };
}
