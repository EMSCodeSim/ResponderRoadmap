import { FREE_ACTIVE_MEMBER_LIMIT } from "./account-access";

// New department codes are distinct from the uncapped legacy DEPARTMENT code.
export const PUBLIC_PLANS = [
  { id: "FREE", name: "Crew", activeMemberCap: FREE_ACTIVE_MEMBER_LIMIT, price: "Free" },
  { id: "STATION", name: "Station", activeMemberCap: 25, price: "$299" },
  { id: "DEPARTMENT_50", name: "Department", activeMemberCap: 50, price: "$499" },
  { id: "DEPARTMENT_PLUS", name: "Department Plus", activeMemberCap: 100, price: "$799" },
  { id: "DIVISION", name: "Division", activeMemberCap: 200, price: "$1,299" },
] as const;

export const annualRates = PUBLIC_PLANS.map((plan, index) => ({
  ...plan,
  range: `${index ? PUBLIC_PLANS[index - 1].activeMemberCap + 1 : 1}–${plan.activeMemberCap}`,
}));

/** Existing founding agreements retain their 75-member allowance.
 * Legacy, test and other custom plans keep their existing unlimited access.
 */
export function activeMemberCapForPlan(plan: string | null | undefined): number | null {
  const id = plan?.trim().toUpperCase();
  if (id === "FOUNDING") return 75;
  return PUBLIC_PLANS.find((tier) => tier.id === id)?.activeMemberCap ?? null;
}

export function planCapacityMessage(plan: string | null | undefined) {
  const cap = activeMemberCapForPlan(plan);
  if (cap === FREE_ACTIVE_MEMBER_LIMIT) return "This free account includes up to five active members. Email EMSCodeSim@gmail.com to upgrade your account.";
  if (cap !== null) return `This department's current plan includes ${cap} active members. Contact support to discuss capacity.`;
  return "This department does not have an active-member cap.";
}
