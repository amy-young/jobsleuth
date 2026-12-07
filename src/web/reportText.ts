import { asRecord } from "./filterAndSortJobs";

// The reports screen's built-in reports and how a question picks one. The chosen report is never stored: it is
// reportFor(box.query), worked out from the box text, so the text and the report can never disagree. A chip chooses its
// report by putting the report's name in the box, so each name must contain one of its own keywords (a test holds that).

export type ReportKey = "benefits" | "pay" | "deadlines";

/** The one list of reports, in the order the chips show them and a question is matched against them. */
export const REPORTS: { key: ReportKey; name: string; keywords: string[] }[] = [
  { key: "benefits", name: "Benefits comparison", keywords: ["benefits", "pto", "health", "retirement", "401k", "parental", "equity"] },
  { key: "pay", name: "Pay ranking against my targets", keywords: ["pay", "salary", "comp", "target"] },
  { key: "deadlines", name: "Upcoming deadlines", keywords: ["deadline", "closing", "due", "soon"] },
];

/** The first report with one of its keywords in the question, ignoring case; null when none has, or the question is blank. */
export function reportFor(query: string): ReportKey | null {
  const question = query.toLowerCase();
  return REPORTS.find((r) => r.keywords.some((k) => question.includes(k)))?.key ?? null;
}

/** What the reports screen keeps across screens and reloads: the box text. */
export interface ReportsBox {
  query: string;
}

export const NO_REPORTS_BOX: ReportsBox = { query: "" };

/** Any stored value as the reports box: a query that is not a string falls back to the empty box. */
export function reportsBoxFrom(value: unknown): ReportsBox {
  const v = asRecord(value);
  return { query: typeof v.query === "string" ? v.query : NO_REPORTS_BOX.query };
}

/** What the screen says when no report matched the question. */
export function noReportText(query: string): string {
  const question = query.trim();
  return question === "" ? "Ask a question or choose a report." : `No report matches “${question}”.`;
}
