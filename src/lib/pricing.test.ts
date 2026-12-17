import { describe, expect, it } from "vitest";
import { annualRates, activeMemberCapForPlan, planCapacityMessage } from "@/lib/pricing";

describe("annual department plans", () => {
  it("publishes consecutive annual rates through 200", () => {
    expect(annualRates.map(({ range, price }) => [range, price])).toEqual([
      ["1–5", "Free"], ["6–25", "$299"], ["26–50", "$499"],
      ["51–100", "$799"], ["101–200", "$1,299"],
    ]);
  });

  it.each(annualRates)("enforces the displayed $name allowance", ({ id, activeMemberCap }) => {
    expect(activeMemberCapForPlan(id)).toBe(activeMemberCap);
    expect(planCapacityMessage(id)).toContain(id === "FREE" ? "five active members" : activeMemberCap + " active members");
  });

  it("preserves negotiated and pilot plans", () => {
    expect(activeMemberCapForPlan("FOUNDING")).toBe(75);
    for (const code of ["LEGACY", "DEPARTMENT", "TEST", null]) expect(activeMemberCapForPlan(code)).toBeNull();
  });
});
