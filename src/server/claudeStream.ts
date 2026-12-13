import type { AskKind, QuestionItem } from "../shared/run";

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
  /** The id of Claude's conversation, which a later run can resume. */
  session?: string;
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
    case "AskUserQuestion":
      return "Asking you a question";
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

/** Claude Code's own limits on a question: at most 4 at once, each with at most 4 choices. */
const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 4;

/**
 * The questions a tool use asks the owner, each string with hidden characters shown as escapes; `unreadable` when it
 * is a question with no text to show; null when the tool asks nothing.
 */
export function questionFrom(tool: string, input: Fields): QuestionItem[] | "unreadable" | null {
  if (tool !== "AskUserQuestion") return null;
  const items = list(input.questions)
    .map(fields)
    .filter((item) => text(item.question).trim())
    .slice(0, MAX_QUESTIONS)
    .map((item) => ({
      question: visible(text(item.question)),
      header: text(item.header) ? visible(text(item.header)) : null,
      options: list(item.options)
        .map(fields)
        .filter((option) => text(option.label).trim())
        .slice(0, MAX_OPTIONS)
        .map((option) => ({ label: visible(text(option.label)), description: text(option.description) ? visible(text(option.description)) : null })),
      multiSelect: item.multiSelect === true,
    }));
  return items.length ? items : "unreadable";
}

/** A conversation's id, when it looks like one: letters, digits and dashes, never first, so on a command line it can only be an id. */
export function sessionId(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9-]{0,99}$/.test(value) ? value : null;
}

const VERB: Record<Exclude<AskKind, "other">, string> = { command: "Run", file: "Change", address: "Open" };

/** What a refused tool use wanted to do, whole, as a card shows it. */
export function refusalFor(tool: string, input: Fields): string {
  const { kind, what } = wanted(tool, input);
  return kind === "other" ? what : `${VERB[kind]} ${what}`;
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
    const session = sessionId(message.session_id);
    return { ...read(message), ...(session ? { session } : {}) };
  };

  function read(message: Fields): Progress {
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
  }
}
