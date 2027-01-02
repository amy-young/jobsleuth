import { expect, test } from "bun:test";
import { fitLabel, fitPair, fitPartLines, GAP_LEAD } from "./fit";

const job = (
  verdict: string | null,
  over: { score?: number | null; strengths?: string[]; gaps?: string[]; folderStatus?: "skipped" | "expired"; ruledOut?: "location" | "language" } = {},
) => ({
  verdict,
  score: 70,
  strengths: ["Led a company-wide rollout", "Second strength"],
  gaps: ["Wants 8+ years in SaaS", "Second gap"],
  ...over,
});

test("each fit verdict becomes its label, icon, tone and reason line, as the table says", () => {
  expect(fitLabel(job("Strong Fit"))).toEqual({ text: "Strong match", icon: "★", tone: "accent", line: "Led a company-wide rollout" });
  expect(fitLabel(job("Good Fit"))).toEqual({ text: "Good match", icon: "✓", tone: "accent", line: "Led a company-wide rollout" });
  expect(fitLabel(job("Moderate Fit"))).toEqual({ text: "Possible match", icon: "◐", tone: "plain", line: "Led a company-wide rollout" });
  for (const verdict of ["Weak Fit", "Poor Fit"]) {
    expect(fitLabel(job(verdict))).toEqual({ text: "Stretch", icon: "↗", tone: "plain", line: "To close the gap: Wants 8+ years in SaaS" });
  }
  expect(GAP_LEAD).toBe("To close the gap: ");
  expect(fitLabel(job(" Strong Fit "))?.text).toBe("Strong match");
});

test("a missing, empty, unknown or decorated verdict gets no label, nor does a job with no score", () => {
  for (const verdict of [null, "", "  ", "strong fit", "Excellent Fit", "Strong Fit <svg onload=alert(1)>", "constructor", "toString"]) {
    expect({ verdict, label: fitLabel(job(verdict)) }).toEqual({ verdict, label: null });
  }
  expect(fitLabel(job(undefined as unknown as null))).toBeNull();
  expect(fitLabel(job("Strong Fit", { score: null }))).toBeNull();
  expect(fitLabel(job("Strong Fit", { score: 0 }))?.text).toBe("Strong match");
});

test("a skipped or expired folder job gets no label, even one scored Strong Fit", () => {
  for (const folderStatus of ["skipped", "expired"] as const) expect(fitLabel(job("Strong Fit", { score: 81, folderStatus }))).toBeNull();
});

test("a job a rule ruled out gets no label, even one scored Good Fit", () => {
  for (const ruledOut of ["location", "language"] as const) expect(fitLabel(job("Good Fit", { score: 72, ruledOut }))).toBeNull();
});

test("a known verdict with nothing in its reason list keeps the label and has no line", () => {
  expect(fitLabel(job("Strong Fit", { strengths: [] }))).toEqual({ text: "Strong match", icon: "★", tone: "accent", line: null });
  expect(fitLabel(job("Good Fit", { strengths: ["   "] }))?.line).toBeNull();
  expect(fitLabel(job("Weak Fit", { gaps: [] }))).toEqual({ text: "Stretch", icon: "↗", tone: "plain", line: null });
  expect(fitLabel(job("Weak Fit", { strengths: [] }))?.line).toBe("To close the gap: Wants 8+ years in SaaS");
});

test("each fit score part becomes a line with its name, its number as given and its share, in the details' order", () => {
  expect(fitPartLines({ technical: 88, experience: 78, behavioral: 84, career: 72.5 })).toEqual([
    "Skills: 88 out of 100, counts for 30%",
    "Career goals: 72.5 out of 100, counts for 30%",
    "Experience: 78 out of 100, counts for 25%",
    "Working style: 84 out of 100, counts for 15%",
  ]);
});

test("the details' two scores show each as given, or are left out when the application has no fit", () => {
  // Both, and equal ones: each number as given, never a difference.
  expect(fitPair(73, 72)).toEqual({ initial: "Initial fit 73", reviewed: "· Reviewed fit 72" });
  expect(fitPair(72, 72)).toEqual({ initial: "Initial fit 72", reviewed: "· Reviewed fit 72" });
  expect(fitPair(72.5, 0)).toEqual({ initial: "Initial fit 72.5", reviewed: "· Reviewed fit 0" });
  // Only the reviewed one: the missing initial score is named, never 0.
  expect(fitPair(null, 72)).toEqual({ initial: "No initial fit", reviewed: "· Reviewed fit 72" });
  // Only the initial one, or neither: no pair, so the details keep the score chip.
  expect(fitPair(73, null)).toBeNull();
  expect(fitPair(null, null)).toBeNull();
});
