import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Block, type Inline, parseInline, parseSummary } from "./summaryMarkdown";

const text = (t: string): Inline => ({ kind: "text", text: t });
const para = (...lines: string[]): Block => ({ kind: "paragraph", lines: lines.map((l) => [text(l)]) });

/** Every node kind in a tree, so a test can say what never appears. */
const inlineKinds = (nodes: Inline[]): string[] => nodes.flatMap((n) => [`inline:${n.kind}`, ...("content" in n ? inlineKinds(n.content) : [])]);
const blockKinds = (blocks: Block[]): string[] =>
  blocks.flatMap((b) => [
    `block:${b.kind}`,
    ...(b.kind === "heading"
      ? inlineKinds(b.content)
      : b.kind === "paragraph"
        ? inlineKinds(b.lines.flat())
        : b.kind === "list"
          ? blockKinds(b.items.flat())
          : b.kind === "table"
            ? inlineKinds([...b.head, ...b.rows.flat()].flat())
            : []),
  ]);
const markdownFixture = (): string => JSON.parse(readFileSync(join(import.meta.dir, "../../fixtures/runs/markdown.jsonl"), "utf8").trim().split("\n").at(-1)!).result;

test("headings become levels 3 and 4 without their #s", () => {
  expect(parseSummary("# One\n## Two ##\n### Three\n###### Six\n#NotAHeading")).toEqual([
    { kind: "heading", level: 3, content: [text("One")] },
    { kind: "heading", level: 3, content: [text("Two")] },
    { kind: "heading", level: 4, content: [text("Three")] },
    { kind: "heading", level: 4, content: [text("Six")] },
    para("#NotAHeading"),
  ]);
});

test("bold, italic and inline code; underscores in names stay; unmatched delimiters stay literal", () => {
  expect(parseInline("**Ranked** *2* __new__ _jobs_ `rank_state.py`")).toEqual([
    { kind: "strong", content: [text("Ranked")] },
    text(" "),
    { kind: "em", content: [text("2")] },
    text(" "),
    { kind: "strong", content: [text("new")] },
    text(" "),
    { kind: "em", content: [text("jobs")] },
    text(" "),
    { kind: "code", text: "rank_state.py" },
  ]);
  expect(parseInline("***both***")).toEqual([{ kind: "strong", content: [{ kind: "em", content: [text("both")] }] }]);
  expect(parseInline("seen_jobs.json and rank_state_v2.py")).toEqual([text("seen_jobs.json and rank_state_v2.py")]);
  expect(parseInline("**Nothing new to rank.")).toEqual([text("**Nothing new to rank.")]);
  expect(parseInline("2 * 3 * 4")).toEqual([text("2 * 3 * 4")]);
  expect(parseInline("\\*not em\\* and ``code with ` inside``")).toEqual([text("*not em* and "), { kind: "code", text: "code with ` inside" }]);
  // Code binds first: a star inside it never closes one outside.
  expect(parseInline("*all `*.json` files*")).toEqual([{ kind: "em", content: [text("all "), { kind: "code", text: "*.json" }, text(" files")] }]);
});

test("lists keep their kind, their first number and what is nested in them", () => {
  expect(parseSummary("3. Three\n4. Four\n   - Remote\n   - **Pay** ok\n\n5. Five\n- Other")).toEqual([
    {
      kind: "list",
      ordered: true,
      start: 3,
      items: [
        [para("Three")],
        [para("Four"), { kind: "list", ordered: false, start: 1, items: [[para("Remote")], [{ kind: "paragraph", lines: [[{ kind: "strong", content: [text("Pay")] }, text(" ok")]] }]] }],
        [para("Five")],
      ],
    },
    { kind: "list", ordered: false, start: 1, items: [[para("Other")]] },
  ]);
  // Two spaces under a numbered item still nest, and a wrapped line stays with its item.
  expect(parseSummary("1. One\n  - a\n2. Two\nwrapped")).toEqual([
    { kind: "list", ordered: true, start: 1, items: [[para("One"), { kind: "list", ordered: false, start: 1, items: [[para("a")]] }], [para("Two", "wrapped")]] },
  ]);
});

test("a table has its head and rows, ragged rows padded or cut to the head", () => {
  expect(parseSummary("| Deadline | Title |\n|:--|--:|\n| 2026-12-18 | **Lead** |\n| 2026-12-20 |\n| a | b \\| c | d |\nafter")).toEqual([
    {
      kind: "table",
      head: [[text("Deadline")], [text("Title")]],
      rows: [
        [[text("2026-12-18")], [{ kind: "strong", content: [text("Lead")] }]],
        [[text("2026-12-20")], []],
        [[text("a")], [text("b | c")]],
      ],
    },
    para("after"),
  ]);
  // Not a table without a delimiter row of as many cells.
  expect(parseSummary("a | b\n|---|")).toEqual([para("a | b", "|---|")]);
});

test("paragraphs keep Claude's line breaks; fenced code, rules and CRLF", () => {
  expect(parseSummary("Ranked 2 new jobs.\r\nBoth fit.\r\n\r\n---\r\n```\r\n## not a heading\r\n**not bold**\r\n```\r\nafter")).toEqual([
    para("Ranked 2 new jobs.", "Both fit."),
    { kind: "rule" },
    { kind: "code", text: "## not a heading\n**not bold**" },
    para("after"),
  ]);
  expect(parseSummary("~~~\nopen to the end")).toEqual([{ kind: "code", text: "open to the end" }]);
});

test("a link is made only for an http or https URL; anything else, and every image, stays as its own text", () => {
  expect(parseInline('See [the **posting**](https://jobs.example.com/x "Posting") now')).toEqual([
    text("See "),
    { kind: "link", href: "https://jobs.example.com/x", content: [text("the "), { kind: "strong", content: [text("posting")] }] },
    text(" now"),
  ]);
  for (const source of ["[bad](javascript:alert(1))", "[data](data:text/html,x)", "[rel](/reports/x)", "![logo](https://jobs.example.com/logo.png)", "[](https://jobs.example.com/x)"]) {
    expect(parseInline(source)).toEqual([text(source)]);
  }
  for (const source of ["<https://jobs.example.com/x>", "https://jobs.example.com/x", "[unclosed](https://jobs.example.com/x"]) {
    expect(parseInline(source)).toEqual([text(source)]);
  }
});

test("raw HTML is text, and no image, script or HTML node kind exists", () => {
  const tree = parseSummary('<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n<a href="javascript:alert(1)">click</a> ![x](https://jobs.example.com/x.png)');
  expect(tree).toEqual([
    para('<script>alert(1)</script>', "<img src=x onerror=alert(1)>", '<a href="javascript:alert(1)">click</a> ![x](https://jobs.example.com/x.png)'),
  ]);
  // The stand-in's Markdown summary uses every kind there is, and nothing else.
  expect(new Set(blockKinds(parseSummary(markdownFixture())))).toEqual(
    new Set(["block:heading", "block:paragraph", "block:list", "block:table", "block:rule", "inline:text", "inline:strong", "inline:em", "inline:code", "inline:link"]),
  );
});

test("a long line with unclosed delimiters parses in one pass, not one per character", () => {
  const unit = "**a *b _c [d](e `f ";
  const line = unit.repeat(Math.ceil(200_000 / unit.length));
  const started = performance.now();
  const tree = parseSummary(`${line}\n- ${line}\n| ${line} |\n|---|`);
  expect(performance.now() - started).toBeLessThan(1_000);
  expect(tree).toHaveLength(3);
  expect(parseSummary(`# ${"#".repeat(200_000)}x`)).toHaveLength(1);
});
