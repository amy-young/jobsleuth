import { safeLink } from "../shared/safeLink";

// Claude's closing summary is Markdown. This turns the part of it a summary uses (headings, paragraphs, lists, tables,
// code, bold, italic and links) into a small tree that SummaryText builds into React elements; nothing is ever parsed as
// HTML. Raw HTML, images, bare URLs and anything not listed stay text. A link node holds only a URL safeLink accepted.
// Every search along a line moves forward and remembers its last answer, so a long line costs a few passes, not one
// per character.

export type Inline =
  | { kind: "text"; text: string }
  | { kind: "strong" | "em"; content: Inline[] }
  | { kind: "code"; text: string }
  | { kind: "link"; href: string; content: Inline[] };

export type Block =
  | { kind: "heading"; level: 3 | 4; content: Inline[] }
  | { kind: "paragraph"; lines: Inline[][] }
  | { kind: "list"; ordered: boolean; start: number; items: Block[][] }
  | { kind: "table"; head: Inline[][]; rows: Inline[][][] }
  | { kind: "code"; text: string }
  | { kind: "rule" };

/** The summary's blocks. `#` and `##` become level 3 and deeper headings level 4, under the run panel's own h2. */
export function parseSummary(text: string): Block[] {
  // Leading tabs count as four spaces, so indents compare as columns.
  return parseBlocks(text.split(/\r?\n/).map((line) => line.replace(/^[ \t]+/, (ws) => ws.replace(/\t/g, "    "))));
}

const FENCE = /^( {0,3})(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]|$)/;
const MARKER = /^( *)([-*+]|\d{1,9}[.)])( +)(?=\S)/;

const blank = (line: string) => line.trim() === "";
const indentOf = (line: string) => {
  let n = 0;
  while (line[n] === " ") n++;
  return n;
};
const isRule = (line: string) => /^(?:-{3,}|\*{3,}|_{3,})$/.test(line.replace(/[ \t]/g, ""));

/** A table row's cells: outer pipes dropped, split on each pipe not escaped with a backslash. */
function cells(line: string): string[] {
  let t = line.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  const out: string[] = [];
  let cell = "";
  for (let j = 0; j < t.length; j++) {
    if (t[j] === "\\" && t[j + 1] === "|") {
      cell += "|";
      j++;
    } else if (t[j] === "|") {
      out.push(cell.trim());
      cell = "";
    } else cell += t[j];
  }
  out.push(cell.trim());
  return out;
}

/** A header row (a line with a pipe) followed by a delimiter row of as many `---` cells. */
function tableAt(lines: string[], i: number): boolean {
  const head = lines[i]!;
  const delimiter = lines[i + 1];
  if (!head.includes("|") || delimiter === undefined || !delimiter.includes("-")) return false;
  const marks = cells(delimiter);
  return marks.every((cell) => /^:?-+:?$/.test(cell)) && marks.length === cells(head).length;
}

const startsBlock = (lines: string[], i: number) => {
  const line = lines[i]!;
  return FENCE.test(line) || HEADING.test(line) || isRule(line) || MARKER.test(line) || tableAt(lines, i);
};

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(line)) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const indent = fence[1]!.length;
      const mark = fence[2]!;
      const body: string[] = [];
      for (i++; i < lines.length; i++) {
        const t = lines[i]!.trim();
        if (t.length >= mark.length && [...t].every((ch) => ch === mark[0])) {
          i++;
          break;
        }
        body.push(lines[i]!.slice(Math.min(indentOf(lines[i]!), indent)));
      }
      blocks.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      let t = line.slice(heading[0].length).trim();
      let e = t.length;
      while (e > 0 && t[e - 1] === "#") e--;
      if (e === 0 || t[e - 1] === " " || t[e - 1] === "\t") t = t.slice(0, e).trim();
      blocks.push({ kind: "heading", level: heading[1]!.length <= 2 ? 3 : 4, content: parseInline(t) });
      i++;
      continue;
    }
    if (isRule(line)) {
      blocks.push({ kind: "rule" });
      i++;
      continue;
    }
    if (tableAt(lines, i)) {
      const head = cells(line);
      const rows: Inline[][][] = [];
      for (i += 2; i < lines.length && !blank(lines[i]!) && lines[i]!.includes("|"); i++) {
        const row = cells(lines[i]!);
        rows.push(head.map((_, c) => parseInline(row[c] ?? "")));
      }
      blocks.push({ kind: "table", head: head.map((cell) => parseInline(cell)), rows });
      continue;
    }
    if (MARKER.test(line)) {
      i = parseList(lines, i, blocks);
      continue;
    }
    const paragraph: Inline[][] = [];
    for (; i < lines.length && !blank(lines[i]!) && (paragraph.length === 0 || !startsBlock(lines, i)); i++) {
      paragraph.push(parseInline(lines[i]!.trim()));
    }
    blocks.push({ kind: "paragraph", lines: paragraph });
  }
  return blocks;
}

/** The list starting at line `start`, pushed onto `blocks`; returns the line after it. */
function parseList(lines: string[], start: number, blocks: Block[]): number {
  const isOrdered = (m: RegExpExecArray) => /\d/.test(m[2]!);
  const first = MARKER.exec(lines[start]!)!;
  const ordered = isOrdered(first);
  const list = { kind: "list" as const, ordered, start: ordered ? parseInt(first[2]!, 10) : 1, items: [] as Block[][] };
  let i = start;
  while (i < lines.length) {
    // A blank line between two items of the same list keeps one list.
    let next = i;
    while (next < lines.length && blank(lines[next]!)) next++;
    const m = next < lines.length ? MARKER.exec(lines[next]!) : null;
    if (!m || isRule(lines[next]!) || isOrdered(m) !== ordered) break;
    i = next;
    const col = m[0].length;
    const body = [lines[i]!.slice(col)];
    for (i++; i < lines.length; i++) {
      const line = lines[i]!;
      if (blank(line)) {
        let after = i;
        while (after < lines.length && blank(lines[after]!)) after++;
        if (after === lines.length || indentOf(lines[after]!) < col) break;
        body.push(...lines.slice(i, after));
        i = after - 1;
        continue;
      }
      const indent = indentOf(line);
      // Indented to the item's text, or a deeper marker (a nested list): part of this item.
      if (indent >= col || (MARKER.test(line) && indent > m[1]!.length)) body.push(line.slice(Math.min(indent, col)));
      // A wrapped line of the item's text.
      else if (!startsBlock(lines, i)) body.push(line);
      else break;
    }
    list.items.push(parseBlocks(body));
  }
  blocks.push(list);
  return i;
}

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const SPACE = /\s/;
const WORD = /[\p{L}\p{N}]/u;
const MAX_DEPTH = 6;

type Line = { s: string; codeEnd: Map<number, number>; inCode: Uint8Array };

/** One line's inlines. Code spans are paired first, as Markdown does, so nothing inside one is read as a delimiter. */
export function parseInline(s: string): Inline[] {
  const codeEnd = new Map<number, number>();
  const inCode = new Uint8Array(s.length);
  const runs: { at: number; len: number }[] = [];
  for (let j = 0; j < s.length; ) {
    if (s[j] === "\\" && PUNCTUATION.test(s[j + 1] ?? "")) j += 2;
    else if (s[j] !== "`") j++;
    else {
      let e = j;
      while (s[e] === "`") e++;
      runs.push({ at: j, len: e - j });
      j = e;
    }
  }
  // Each run is closed by the next run of the same length.
  const byLength = new Map<number, number[]>();
  runs.forEach(({ len }, k) => {
    const same = byLength.get(len);
    if (same) same.push(k);
    else byLength.set(len, [k]);
  });
  const seen = new Map<number, number>();
  for (let k = 0; k < runs.length; ) {
    const { at, len } = runs[k]!;
    const same = byLength.get(len)!;
    let p = seen.get(len) ?? 0;
    while (p < same.length && same[p]! <= k) p++;
    seen.set(len, p);
    if (p === same.length) {
      k++;
      continue;
    }
    const close = runs[same[p]!]!.at;
    codeEnd.set(at, close);
    inCode.fill(1, at, close + len);
    k = same[p]! + 1;
  }
  return inlines({ s, codeEnd, inCode }, 0, s.length, 0);
}

/** The first index from `from` where `hit` holds, or -1. It remembers its last answer, so forward searches share a pass. */
function finder(end: number, hit: (j: number) => boolean) {
  let searchedFrom = Infinity;
  let found = -1;
  return (from: number) => {
    if (from < searchedFrom || (found !== -1 && from > found)) {
      let j = from;
      while (j < end && !hit(j)) j++;
      searchedFrom = from;
      found = j < end ? j : -1;
    }
    return found;
  };
}

function inlines(line: Line, start: number, end: number, depth: number): Inline[] {
  const { s, codeEnd, inCode } = line;
  const out: Inline[] = [];
  let text = "";
  const push = (node: Inline) => {
    if (text) out.push({ kind: "text", text });
    text = "";
    out.push(node);
  };
  const finders = new Map<string, (from: number) => number>();
  const find = (key: string, from: number, hit: (j: number) => boolean) => {
    let f = finders.get(key);
    if (!f) finders.set(key, (f = finder(end, hit)));
    return f(from);
  };
  const runEnd = (j: number, c: string) => {
    while (j < end && s[j] === c) j++;
    return j;
  };
  // A closing run of `c`, at least k long: not after a space, and for `_` not followed by a letter or digit.
  const closer = (c: string, k: number) => (j: number) =>
    s[j] === c &&
    s[j - 1] !== c &&
    s[j - 1] !== "\\" &&
    !inCode[j] &&
    !SPACE.test(s[j - 1]!) &&
    runEnd(j, c) - j >= k &&
    (c === "*" || !WORD.test(s[runEnd(j, c)] ?? ""));

  /** `[label](url)` or `[label](url "title")` from the `[` at `open`. */
  const link = (open: number) => {
    const close = find("]", open + 1, (j) => s[j] === "]" && s[j - 1] !== "\\" && !inCode[j]);
    if (close <= open + 1 || close + 1 >= end || s[close + 1] !== "(") return null;
    const stop = find(")", close + 2, (j) => s[j] === ")" || SPACE.test(s[j]!));
    if (stop < 0) return null;
    let last = stop;
    if (s[stop] !== ")") {
      while (last < end && s[last] === " ") last++;
      if (s[last] !== '"') return null;
      const quote = find('"', last + 1, (j) => s[j] === '"');
      if (quote < 0) return null;
      for (last = quote + 1; last < end && s[last] === " "; ) last++;
      if (last >= end || s[last] !== ")") return null;
    }
    return { labelEnd: close, url: s.slice(close + 2, stop), end: last + 1 };
  };

  let i = start;
  while (i < end) {
    const c = s[i]!;
    const code = codeEnd.get(i);
    if (code !== undefined) {
      const len = runEnd(i, "`") - i;
      let inner = s.slice(i + len, code);
      if (inner.length > 2 && inner.startsWith(" ") && inner.endsWith(" ") && inner.trim()) inner = inner.slice(1, -1);
      push({ kind: "code", text: inner });
      i = code + len;
    } else if (c === "\\" && i + 1 < end && PUNCTUATION.test(s[i + 1]!)) {
      text += s[i + 1];
      i += 2;
    } else if (c === "[" || (c === "!" && s[i + 1] === "[" && i + 1 < end)) {
      const open = c === "[" ? i : i + 1;
      const found = link(open);
      // An image is never loaded, and a link safeLink refuses keeps its whole source as text.
      const href = found && c === "[" ? safeLink(found.url) : null;
      if (found && href && depth < MAX_DEPTH) {
        push({ kind: "link", href, content: inlines(line, open + 1, found.labelEnd, depth + 1) });
        i = found.end;
      } else if (found) {
        text += s.slice(i, found.end);
        i = found.end;
      } else {
        text += c;
        i++;
      }
    } else if (c === "*" || c === "_") {
      const after = runEnd(i, c);
      const opens = after < end && !SPACE.test(s[after]!) && (c === "*" || !WORD.test(s[i - 1] ?? "")) && depth < MAX_DEPTH;
      let matched = false;
      for (const k of !opens ? [] : after - i >= 2 ? [2, 1] : [1]) {
        const j = find(`${c}${k}`, after, closer(c, k));
        if (j < 0) continue;
        const close = runEnd(j, c);
        push({ kind: k === 2 ? "strong" : "em", content: inlines(line, i + k, close - k, depth + 1) });
        i = close;
        matched = true;
        break;
      }
      if (!matched) {
        text += s.slice(i, after);
        i = after;
      }
    } else {
      text += c;
      i++;
    }
  }
  if (text) out.push({ kind: "text", text });
  return out;
}
