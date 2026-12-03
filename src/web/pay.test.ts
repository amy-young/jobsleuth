import { expect, test } from "bun:test";
import type { Pay, PayVerdict, Snapshot } from "../shared/snapshot";
import { PAY_VERDICTS, type PayTone, payChip } from "./pay";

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
  expect(payChip(null, targets)).toEqual({ text: "No pay listed", label: null, tone: "none" });
});

test("each verdict has its plain-English label and colour", () => {
  const expected: Record<PayVerdict, [string, PayTone]> = {
    optimum: ["Optimum", "good"],
    target: ["Target", "accent"],
    floor: ["Floor", "accent"],
    total_comp: ["Total comp", "accent"],
    below_floor: ["Below floor", "bad"],
    total_comp_below_floor: ["Total comp, below floor", "bad"],
  };
  for (const [verdict, [label, tone]] of Object.entries(expected) as [PayVerdict, [string, PayTone]][]) {
    const chip = payChip(pay({ verdict }), targets);
    expect({ verdict, label: chip.label, tone: chip.tone }).toEqual({ verdict, label, tone });
    expect(label).not.toBe(verdict);
    expect(label).not.toContain("_");
  }
  expect(Object.keys(PAY_VERDICTS).sort()).toEqual(Object.keys(expected).sort());
});
