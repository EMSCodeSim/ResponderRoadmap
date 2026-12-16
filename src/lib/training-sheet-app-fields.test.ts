import { describe, expect, it } from "vitest";
import { elapsedTrainingHours, roundTrainingHours, trainingCeOptions } from "./training-sheet-app-fields";

describe("Training Sheet app field parity", () => {
  it("computes rounded elapsed hours and does not treat missing or reversed times as zero", () => {
    expect(roundTrainingHours(1.13)).toBe(1.25);
    expect(elapsedTrainingHours("2026-12-12T08:00", "2026-12-12T09:08")).toBe(1.25);
    expect(elapsedTrainingHours("2026-12-12T09:00", "2026-12-12T08:00")).toBeNull();
    expect(elapsedTrainingHours("2026-12-12T09:00", "")).toBeNull();
  });
  it("exposes saved CE categories even when the set has no default hours", () => {
    expect(trainingCeOptions([{ id: "a", kind: "EMS_CE_LIST", name: "Local CE", data: { ceGroups: [{ name: "Airway", categories: ["Basics", "Basics", " "] }] } }]))
      .toEqual([{ id: "a:0", name: "Local CE · Airway", categories: ["Airway — Basics"] }]);
  });
});
