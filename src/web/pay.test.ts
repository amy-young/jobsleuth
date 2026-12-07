import { expect, test } from "bun:test";
import type { Pay, PayVerdict, Snapshot } from "../shared/snapshot";
import { PAY_VERDICTS, type ChipTone, payChip, payNotes, targetsText } from "./pay";

const targets: Snapshot["targets"] = { currency: "USD", unit: "thousands", floor: 170, target: 200, optimum: 240 };
const pay = (over: Partial<Pay>): Pay => ({
  min: 185, max: 230, single: false, totalComp: false, basis: null, verdict: "target", minBelowFloor: false, ...over,
});

test("the chip shows the posted range in the snapshot's currency and unit", () => {
  expect(payChip(pay({}), targets).text).toBe("$185K–$230K");
  expect(payChip(pay({ min: 950, max: 1200 }), targets).text).toBe("$950K–$1.2M");
});

test("a single figure shows once", () => {
  expect(payChip(pay({ min: 200, max: 200, single: true }), targets).text).toBe("$200K");
});

test("no pay says so, in grey", () => {
  expect(payChip(null, targets)).toEqual({ text: "No pay listed", label: null, tone: "plain" });
});

test("each verdict has its plain-English label and colour", () => {
  const expected: Record<PayVerdict, [string, ChipTone]> = {
    optimum: ["Optimum", "good"],
    target: ["Target", "accent"],
    floor: ["Floor", "accent"],
    total_comp: ["Total comp", "accent"],
    below_floor: ["Below floor", "warn"],
    total_comp_below_floor: ["Total comp, below floor", "warn"],
  };
  for (const [verdict, [label, tone]] of Object.entries(expected) as [PayVerdict, [string, ChipTone]][]) {
    const chip = payChip(pay({ verdict }), targets);
    expect({ verdict, label: chip.label, tone: chip.tone }).toEqual({ verdict, label, tone });
  }
  expect(Object.keys(PAY_VERDICTS).sort()).toEqual(Object.keys(expected).sort());
});

test("the details add a line for total comp, the basis and a low end below the floor, in that order", () => {
  expect(payNotes(pay({}), targets)).toEqual([]);
  expect(payNotes(pay({ basis: "   " }), targets)).toEqual([]);
  expect(payNotes(null, targets)).toEqual([]);
  expect(payNotes(pay({ totalComp: true, basis: "Total cash", minBelowFloor: true }), targets)).toEqual([
    "Total compensation, not base pay",
    "Basis: Total cash",
    "The low end is below your floor of $170K",
  ]);
});

test("the floor in the below-floor line comes from the targets", () => {
  expect(payNotes(pay({ minBelowFloor: true }), { ...targets, floor: 155 })).toEqual(["The low end is below your floor of $155K"]);
});

test("the targets line names the floor, target and optimum from the snapshot's targets", () => {
  expect(targetsText(targets)).toBe("Your targets: floor $170K, target $200K, optimum $240K");
});
