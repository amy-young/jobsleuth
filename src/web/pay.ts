import type { Pay, PayVerdict, Snapshot } from "../shared/snapshot";

// The one place a pay verdict becomes words and a colour. Every screen that shows pay imports it,
// so no raw verdict code reaches the screen. The verdict is shown as given, never recalculated.

/**
 * The colour of every toned chip (`.paychip`, `.flag`): a class name in jobsleuth.css. Never a verdict code.
 * `warn` (below floor) and `plain` (no pay listed) are pay chip tones only; jobsleuth.css styles them on `.paychip` alone.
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

/** What a pay chip says: the posted range, the verdict in words, and its tone. */
export function payChip(pay: Pay | null, targets: Targets): { text: string; label: string | null; tone: ChipTone } {
  if (!pay) return { text: "No pay listed", label: null, tone: "plain" };
  const money = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: targets.currency,
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const fmt = (n: number) => money.format(n * UNIT[targets.unit]);
  const text = pay.single ? fmt(pay.min) : `${fmt(pay.min)}–${fmt(pay.max)}`;
  return { text, ...PAY_VERDICTS[pay.verdict] };
}
