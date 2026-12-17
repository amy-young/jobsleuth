import type { Pay, PayVerdict, Snapshot } from "../shared/snapshot";

// The one place a pay verdict becomes words and a colour. Every screen that shows pay imports it,
// so no raw verdict code reaches the screen. The verdict is shown as given, never recalculated.

/**
 * The colour of every toned chip (`.paychip`, `.flag`, `.fitlabel`): a class name in jobsleuth.css. Never a verdict code.
 * `warn` (below floor) is a pay chip tone only; `plain` is the no-pay chip's and the lower fit labels'. jobsleuth.css
 * styles neither on `.flag`.
 */
export type ChipTone = "good" | "accent" | "warn" | "plain" | "check" | "none";

export const PAY_VERDICTS: Record<PayVerdict, { label: string; tone: ChipTone }> = {
  optimum: { label: "Optimum", tone: "good" },
  target: { label: "Target", tone: "accent" },
  floor: { label: "Floor", tone: "accent" },
  total_comp: { label: "Total comp", tone: "accent" },
  below_floor: { label: "Below floor", tone: "warn" },
  total_comp_below_floor: { label: "Total comp, below floor", tone: "warn" },
};

type Targets = Snapshot["targets"];
const UNIT: Record<Targets["unit"], number> = { thousands: 1000 };

/** An amount in the snapshot's currency and unit, for example $185K. */
export function money(n: number, targets: Targets): string {
  const format = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: targets.currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  return format.format(n * UNIT[targets.unit]);
}

/** What goes before and after an amount typed in the snapshot's unit, for example "$" and "K" around 90. */
export function moneyAround(targets: Targets): { before: string; after: string } {
  const [before = "", after = ""] = money(1, targets).split("1");
  return { before, after };
}

/** What a pay chip says: the posted range, the verdict in words, and its tone. */
export function payChip(pay: Pay | null, targets: Targets): { text: string; label: string | null; tone: ChipTone } {
  if (!pay) return { text: "No pay listed", label: null, tone: "plain" };
  const text = pay.single ? money(pay.min, targets) : `${money(pay.min, targets)}–${money(pay.max, targets)}`;
  return { text, ...PAY_VERDICTS[pay.verdict] };
}

/** The lines under the pay chip in a job's details: total comp, the basis as given, and a low end below the floor. */
export function payNotes(pay: Pay | null, targets: Targets): string[] {
  if (!pay) return [];
  const notes: string[] = [];
  if (pay.totalComp) notes.push("Total compensation, not base pay");
  if (pay.basis?.trim()) notes.push(`Basis: ${pay.basis}`);
  if (pay.minBelowFloor) notes.push(`The low end is below your floor of ${money(targets.floor, targets)}`);
  return notes;
}

/** The snapshot's pay targets in words, for example "Your targets: floor $160K, target $200K, optimum $240K". */
export function targetsText(targets: Targets): string {
  return `Your targets: floor ${money(targets.floor, targets)}, target ${money(targets.target, targets)}, optimum ${money(targets.optimum, targets)}`;
}
