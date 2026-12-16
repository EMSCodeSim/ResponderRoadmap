/** Opt-in starter systems. Local systems and historical score sheets are not rewritten. */
export const STANDARD_GRADING_PREFIX = "standard-grading:";

const standards = [
  { key: "pass-fail", name: "Pass/Fail", fields: [["result", "Pass/Fail", "PASS_FAIL", true]] },
  { key: "percentage", name: "Percentage", fields: [["percent", "Percent", "PERCENT", true], ["result", "Pass/Fail", "PASS_FAIL", true]] },
  { key: "letter", name: "Letter Grade", fields: [["letter", "Letter Grade", "LETTER_GRADE", true]] },
  { key: "one-to-ten", name: "1 to 10", fields: [["score", "Score 1-10", "SCORE_1_10", true], ["result", "Pass/Fail Score", "PASS_FAIL", true]] },
  { key: "cpr", name: "CPR Grading", fields: [["written", "Written Test", "PERCENT", true], ["ccf", "CCF Score", "PERCENT", false]] },
] as const;

export function standardGradingSystems() {
  return standards.map(({ key, name, fields }) => ({
    id: STANDARD_GRADING_PREFIX + key,
    kind: "GRADING" as const,
    name: `${name} (standard)`,
    standard: true as const,
    archived: false as const,
    revision: 1,
    createdAt: null,
    updatedAt: null,
    data: {
      // These starters capture the evaluator's scores. They do not invent pass marks.
      gradingConfig: { writtenTestEnabled: false, writtenTestPassPercent: null, ccfEnabled: false, ccfPassPercent: null, rmsEntryCategories: [] as string[] },
      customFields: fields.map(([id, label, type, required]) => ({ id: `grade-${key}-${id}`, label, type, required, description: "", appliesTo: "RESULT" as const })),
    },
  }));
}
