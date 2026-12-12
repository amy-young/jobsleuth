import { Fragment, type ReactNode } from "react";
import { type Block, type Inline, parseSummary } from "./summaryMarkdown";

// Claude's closing summary, built from its Markdown (parseSummary) into React elements. Every string is a React child,
// so it is escaped as text; the one link this makes opens in a new tab and holds only a URL safeLink accepted.

function inlines(nodes: Inline[]): ReactNode[] {
  return nodes.map((node, i) => {
    switch (node.kind) {
      case "text":
        return node.text;
      case "strong":
        return <strong key={i}>{inlines(node.content)}</strong>;
      case "em":
        return <em key={i}>{inlines(node.content)}</em>;
      case "code":
        return <code key={i}>{node.text}</code>;
      case "link":
        return (
          <a key={i} href={node.href} target="_blank" rel="noopener noreferrer">
            {inlines(node.content)}
          </a>
        );
    }
  });
}

/** A paragraph's lines, with the line breaks Claude wrote between them. */
const lines = (all: Inline[][]) =>
  all.map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {inlines(line)}
    </Fragment>
  ));

function block(b: Block, key: number): ReactNode {
  switch (b.kind) {
    case "heading":
      return b.level === 3 ? <h3 key={key}>{inlines(b.content)}</h3> : <h4 key={key}>{inlines(b.content)}</h4>;
    case "paragraph":
      return <p key={key}>{lines(b.lines)}</p>;
    case "list": {
      // An item's first paragraph sits in the li itself, so a short list reads as one.
      const items = b.items.map((item, i) => (
        <li key={i}>{item.map((part, j) => (j === 0 && part.kind === "paragraph" ? <Fragment key={j}>{lines(part.lines)}</Fragment> : block(part, j)))}</li>
      ));
      return b.ordered ? (
        <ol key={key} start={b.start === 1 ? undefined : b.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case "table":
      return (
        // Focusable, so a keyboard can scroll a table wider than the panel sideways.
        <div key={key} className="tablewrap" tabIndex={0} role="region" aria-label="Table in Claude's summary">
          <table>
            <thead>
              <tr>
                {b.head.map((cell, i) => (
                  <th key={i} scope="col">
                    {inlines(cell)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, i) => (
                <tr key={i}>
                  {row.map((cell, j) => (
                    <td key={j}>{inlines(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "code":
      return (
        <pre key={key}>
          <code>{b.text}</code>
        </pre>
      );
    case "rule":
      return <hr key={key} />;
  }
}

export function SummaryText({ text }: { text: string }) {
  return <>{parseSummary(text).map(block)}</>;
}
