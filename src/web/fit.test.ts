import { expect, test } from "bun:test";
import { FIT_HINT, FIT_LABELS, fitLabel, GAP_LEAD } from "./fit";

const job = (verdict: string | null, over: { score?: number | null; strengths?: string[]; gaps?: string[] } = {}) => ({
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

test("a known verdict with nothing in its reason list keeps the label and has no line", () => {
  expect(fitLabel(job("Strong Fit", { strengths: [] }))).toEqual({ text: "Strong match", icon: "★", tone: "accent", line: null });
  expect(fitLabel(job("Good Fit", { strengths: ["   "] }))?.line).toBeNull();
  expect(fitLabel(job("Weak Fit", { gaps: [] }))).toEqual({ text: "Stretch", icon: "↗", tone: "plain", line: null });
  expect(fitLabel(job("Weak Fit", { strengths: [] }))?.line).toBe("To close the gap: Wants 8+ years in SaaS");
});

test("the reason line is the snapshot text as given", () => {
  const strength = "  Built <b>dashboards</b> & ran training  ";
  expect(fitLabel(job("Good Fit", { strengths: [strength] }))?.line).toBe(strength);
});

test("no fit label is ever a warning tone, and the hint shows no percentage", () => {
  for (const { tone } of Object.values(FIT_LABELS)) expect(["accent", "plain"]).toContain(tone);
  expect(FIT_HINT).toBe("How well this posting fits your profile. It doesn't predict whether you'll be hired.");
  expect(FIT_HINT).not.toContain("%");
});
