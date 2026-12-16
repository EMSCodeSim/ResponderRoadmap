export type GradeField = { id: string; label: string; type: string; required: boolean; minimum?: number };
export type AssignmentGrading = { name: string; fields: GradeField[] };
export type GradeValues = Record<string, string>;

export const ASSIGNMENT_LETTER_GRADES = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F"];

const fieldTypes = new Set(["TEXT", "NUMBER", "PERCENT", "PASS_FAIL", "LETTER_GRADE", "SCORE_1_10", "CHECKBOX"]);

export function gradingSnapshot(name: string, dataJson: string): AssignmentGrading {
  const data = JSON.parse(dataJson);
  const fields: GradeField[] = (Array.isArray(data.customFields) ? data.customFields : []).map((field: GradeField, i: number) => {
    if (!field || !fieldTypes.has(field.type) || !field.label?.trim()) throw new Error("This grading system has an unsupported field.");
    return { id: `field-${i}`, label: field.label, type: field.type, required: field.required !== false };
  });
  for (const [id, label] of [["writtenTest", "Written test"], ["ccf", "Chest compression fraction"]] as const) {
    if (data.gradingConfig?.[`${id}Enabled`] !== true) continue;
    const minimum = data.gradingConfig[`${id}PassPercent`];
    fields.push({ id, label, type: "PERCENT", required: true, ...(Number.isFinite(minimum) ? { minimum } : {}) });
  }
  if (!fields.length) throw new Error("Choose a grading system with at least one score or result field.");
  return { name, fields };
}

export function readAssignmentGrading(value: string | null | undefined): AssignmentGrading | null {
  if (!value) return null;
  return JSON.parse(value) as AssignmentGrading;
}

export function validateGrades(grading: AssignmentGrading, input: unknown, approving: boolean): GradeValues {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const values: GradeValues = {};
  for (const field of grading.fields) {
    const raw = Object.prototype.hasOwnProperty.call(source, field.id) ? source[field.id] : "";
    if (typeof raw !== "string") throw new Error(`Enter a valid value for ${field.label}.`);
    const value = raw.trim();
    if (!value) {
      if (approving && field.required) throw new Error(`Enter ${field.label} before approving. Use the web evaluation page to grade this Assignment.`);
      continue;
    }
    let invalid = value.length > 500;
    if (field.type === "PERCENT" || field.type === "NUMBER" || field.type === "SCORE_1_10") {
      const score = Number(value);
      invalid ||= !Number.isFinite(score) || (field.type === "PERCENT" && (score < 0 || score > 100)) || (field.type === "SCORE_1_10" && (score < 1 || score > 10 || !Number.isInteger(score)));
    }
    if (field.type === "PASS_FAIL") invalid ||= !["PASS", "FAIL"].includes(value);
    if (field.type === "LETTER_GRADE") invalid ||= !ASSIGNMENT_LETTER_GRADES.includes(value);
    if (field.type === "CHECKBOX") invalid ||= !["YES", "NO"].includes(value);
    if (invalid) throw new Error(`Enter a valid value for ${field.label}.`);
    if (approving && ((field.type === "PASS_FAIL" && value === "FAIL") || (field.type === "LETTER_GRADE" && value === "F") || (field.minimum !== undefined && Number(value) < field.minimum))) {
      throw new Error(`${field.label} did not pass. Select Needs remediation and explain what to correct.`);
    }
    values[field.id] = value;
  }
  return values;
}
