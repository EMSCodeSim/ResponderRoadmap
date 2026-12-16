import { describe, expect, it } from "vitest";
import { summarizeShiftTrainingProgress, type TrainingProgressMember } from "./shift-training-progress";

function member(id: string, shift: string | null, overrides: Partial<TrainingProgressMember> = {}): TrainingProgressMember {
  return { memberId: id, memberName: id, shift, trainingHoursByCategory: {}, topicCoverage: [], ...overrides };
}

const skill = { templateId: "annual", templateTitle: "Annual skills", topic: "Radio handoff" };

describe("shift training progress", () => {
  it("counts only members expected to meet the target, including those with no hours", () => {
    const [target] = summarizeShiftTrainingProgress([
      member("Emily", "Shift A", { trainingHoursByCategory: { EMS: { actual: 8, target: 8 } } }),
      member("Max", "a shift", { trainingHoursByCategory: { EMS: { actual: 0, target: 12 } } }),
      member("Blair", "A", { trainingHoursByCategory: { EMS: { actual: 30, target: 0 } } }),
      member("Chris", "B"),
      member("Sam", "Volunteers", { trainingHoursByCategory: { EMS: { actual: 4, target: 4 } } }),
      member("Dee", null, { trainingHoursByCategory: { EMS: { actual: 1, target: 4 } } }),
    ]);
    expect(target.shifts.map(({ label, met, expected }) => [label, met, expected])).toEqual([
      ["Shift A", 1, 2], ["Shift B", 0, 0], ["Volunteers", 1, 1], ["No shift assigned", 0, 1],
    ]);
    expect(target.shifts[0].members.map(({ name, detail }) => [name, detail])).toEqual([
      ["Max", "0 of 12 hours"], ["Emily", "8 of 8 hours"],
    ]);
  });

  it("distinguishes passing evidence, unevaluated practice, and follow-up", () => {
    const [target] = summarizeShiftTrainingProgress([
      member("Amy", "C", { topicCoverage: [{ ...skill, passCount: 1, practiceCount: 1, followUpCount: 0 }] }),
      member("Bryn", "C", { topicCoverage: [{ ...skill, passCount: 0, practiceCount: 1, followUpCount: 0 }] }),
      member("Cory", "C", { topicCoverage: [{ ...skill, passCount: 1, practiceCount: 2, followUpCount: 1 }] }),
      member("Dana", "C", { topicCoverage: [{ ...skill, passCount: 0, practiceCount: 0, followUpCount: 0 }] }),
      member("Eli", "C"),
    ]);
    expect(target.shifts[0]).toMatchObject({ met: 1, expected: 4 });
    expect(target.shifts[0].members.map(({ detail }) => detail)).toEqual([
      "Practiced; no passing result recorded", "Evaluation follow-up flagged", "No practice recorded", "Passing result recorded",
    ]);
  });

  it("keeps identical skill names in different task books separate", () => {
    const observations = { passCount: 1, practiceCount: 1, followUpCount: 0 };
    const rows = [member("Amy", "A", { topicCoverage: [
      { ...skill, ...observations },
      { ...skill, ...observations, templateId: "intro", templateTitle: "New recruit" },
    ] })];
    expect(summarizeShiftTrainingProgress(rows).map((target) => target.label)).toEqual([
      "Radio handoff · Annual skills", "Radio handoff · New recruit",
    ]);
  });

  it("does not imply completion when no requirements are configured", () => {
    expect(summarizeShiftTrainingProgress([member("Amy", "A")])).toEqual([]);
  });
});
