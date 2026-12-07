import type { Application, BenefitItem, Company, Id, ResearchAlert } from "../shared/snapshot";
import { APPLICATION_MISSING, daysText } from "./applicationText";
import { findApplication } from "./findApplication";
import { formatSnapshotDate } from "./formatSnapshotDate";

// How the research screen and the benefits comparison word the snapshot's research, and which entries they show.
// Nothing here is snapshot data: the screens render these as React text around the snapshot's own strings.

type BenefitKey = keyof NonNullable<Company["benefits"]>["items"];

// Keyed by the schema's benefit items, so a new item in the snapshot type is a type error until it has a label.
const BENEFIT_LABELS = {
  pto: "PTO",
  health: "Health",
  retirement: "Retirement",
  parental_leave: "Parental leave",
  equity: "Equity",
  other: "Other",
} satisfies Record<BenefitKey, string>;

/** The benefits comparison's rows, in order: one per benefit item. */
export const BENEFIT_ROWS = (Object.keys(BENEFIT_LABELS) as BenefitKey[]).map((key) => ({ key, label: BENEFIT_LABELS[key] }));

/** Where a benefit value came from, in words. */
export const BASIS_LABELS: Record<BenefitItem["basis"], string> = {
  posting: "Posting",
  company_page: "Company page",
  third_party: "Third party",
  unknown: "Unknown",
};

/** What a benefit with no value says. */
export const NOT_FOUND = "Not found";

/** The benefit's value, or "Not found" when the snapshot has none (empty or only spaces). */
export function benefitValueText(item: BenefitItem): string {
  return item.value.trim() === "" ? NOT_FOUND : item.value;
}

/** Why a company is in the research gaps. */
export const ALERT_REASONS: Record<ResearchAlert["reason"], string> = {
  stale: "Research is stale",
  undated: "Research has no date",
  missing: "Not researched",
};

/** A research age the snapshot counts in days: "50 days old". */
export function ageText(ageDays: number): string {
  return `${daysText(ageDays)} old`;
}

/** When a company's research was fetched and how old it is, as the snapshot gives them. */
export function researchAgeText(fetchedDate: string | null, ageDays: number | null): string {
  if (fetchedDate === null) return "Fetch date not in the snapshot";
  const fetched = `Fetched ${formatSnapshotDate(fetchedDate)}`;
  return ageDays === null ? fetched : `${fetched} · ${ageText(ageDays)}`;
}

/**
 * The applications the ids name, by role, or "Application not in this snapshot" with the id when none has it;
 * "No open applications" when there are no ids. Joined through findApplication, as every screen does.
 */
export function openApplicationsText(ids: Id[], applications: Application[]): string {
  if (ids.length === 0) return "No open applications";
  const named = ids.map((id) => findApplication(applications, id)?.role ?? `${APPLICATION_MISSING} (${id})`);
  return `Open applications: ${named.join("; ")}`;
}

export const RESEARCH_GAPS = "Research gaps";
export const STALE_PILL = "Stale";
export const UNREADABLE_PILL = "Unreadable";
export const NOT_RESEARCHED = ALERT_REASONS.missing;
export const NO_RESEARCH = "No company research in this snapshot.";
export const NO_BENEFITS = "No benefits on file in this snapshot.";
export const NOT_IN_SNAPSHOT = "Not in the snapshot";
export const NONE_LISTED = "None listed";

/** The companies the benefits comparison compares: the research entries with benefits, in snapshot order. */
export function comparedCompanies(research: Company[]): (Company & { benefits: NonNullable<Company["benefits"]> })[] {
  return research.filter((c): c is Company & { benefits: NonNullable<Company["benefits"]> } => c.benefits !== null);
}

/** The research alerts for companies with no research at all: each gets a "Not researched" card. */
export function missingAlerts(alerts: ResearchAlert[]): ResearchAlert[] {
  return alerts.filter((a) => a.reason === "missing");
}
