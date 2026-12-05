import { trainingSheetInputToIso } from "./training-sheet-local-time";

/**
 * Mirrors class-closure rules for an immediate preview of unsaved documentation
 * and roster values. The approval endpoint still revalidates the saved record.
 */
type PresentResult = { requirementId: string; result: string };
type CloseoutStudent = {
  name: string;
  attendance: string;
  writtenScore: number | null;
  ccfScore: number | null;
  customValues: Record<string, string | number | boolean | null>;
  results: PresentResult[];
};
type CloseoutClass = {
  title: string;
  trainingCategory: string;
  startsAt: string;
  endsAt: string | null;
  location: string;
  station?: string;
  shift?: string;
  notes: string;
  creditHours: number;
  requiredFields?: string[];
  proctors: unknown[];
  customFields: Array<{ id: string; label: string; type: string; required: boolean; appliesTo?: string }>;
  sections: Array<{ skills: Array<{ id: string; required: boolean }> }>;
  roster: CloseoutStudent[];
  gradingConfig: { writtenTestEnabled?: boolean; writtenTestPassPercent?: number | null; ccfEnabled?: boolean; ccfPassPercent?: number | null };
};
export type CloseoutDraft = {
  start: string;
  end: string;
  location: string;
  station: string;
  shift: string;
  hours: string;
  objectives: string;
  narrative: string;
  notes: string;
  ceHours: number[];
};
export type ApprovalBlocker = { code: string; message: string };

function timestamp(value: string | null) {
  return value ? new Date(value).getTime() : NaN;
}

export function documentationInputBlockers(draft: CloseoutDraft, requireEnd = false): ApprovalBlocker[] {
  const blockers: ApprovalBlocker[] = [];
  const start = timestamp(trainingSheetInputToIso(draft.start));
  const end = timestamp(trainingSheetInputToIso(draft.end));
  if (!Number.isFinite(start)) blockers.push({ code: "DATE", message: "Enter a valid actual start time." });
  if ((requireEnd || draft.end) && !Number.isFinite(end)) blockers.push({ code: "END_TIME", message: "Enter a valid actual end time." });
  else if (Number.isFinite(start) && end < start) blockers.push({ code: "END_ORDER", message: "End time cannot be before the start time." });
  const hours = Number(draft.hours);
  if (!Number.isFinite(hours) || hours < 0 || hours > 24) blockers.push({ code: "HOURS_RANGE", message: "Enter credit hours between 0 and 24, or leave it blank." });
  if (draft.ceHours.some((hours) => !Number.isFinite(hours) || hours < 0 || hours > 24) ||
      draft.ceHours.reduce((sum, hours) => sum + hours, 0) > 24) {
    blockers.push({ code: "CE_HOURS", message: "Total continuing education allocations cannot exceed 24 hours." });
  }
  if (Number.isFinite(start) && Number.isFinite(end) && end >= start && draft.ceHours.reduce((sum, hours) => sum + hours, 0) > Math.round((end - start) / 900000) / 4) {
    blockers.push({ code: "CE_DURATION", message: "Assigned CE credit cannot exceed the rounded training duration." });
  }
  return blockers;
}

function names(rows: CloseoutStudent[]) {
  return rows.slice(0, 3).map(({ name }) => name).join(", ") + (rows.length > 3 ? ` and ${rows.length - 3} more` : "");
}

export function trainingSheetApprovalBlockers(sheet: CloseoutClass, draft?: CloseoutDraft): ApprovalBlocker[] {
  const blockers = draft ? documentationInputBlockers(draft, true) : [];
  const add = (code: string, message: string) => {
    if (!blockers.some((item) => item.code === code)) blockers.push({ code, message });
  };
  const required = new Set(sheet.requiredFields);
  const start = draft ? trainingSheetInputToIso(draft.start) : sheet.startsAt;
  const end = draft ? trainingSheetInputToIso(draft.end) : sheet.endsAt;
  const validStart = Number.isFinite(timestamp(start));
  const validEnd = Number.isFinite(timestamp(end));
  if (required.has("TITLE") && !sheet.title.trim()) add("TITLE", "Enter the training title.");
  if (required.has("DATE") && !validStart) add("DATE", "Enter the training date and start time.");
  if (required.has("END_TIME") && !validEnd) add("END_TIME", "Enter the actual end time.");
  if (sheet.proctors.length === 0) add("INSTRUCTOR", "Assign an approved instructor or proctor to this sheet.");
  if (required.has("CATEGORY") && !sheet.trainingCategory.trim()) add("CATEGORY", "Choose a training category.");
  if (required.has("LOCATION") && !(draft?.location ?? sheet.location).trim()) add("LOCATION", "Enter the training location.");
  if (required.has("STATION") && !(draft?.station ?? sheet.station ?? "").trim()) add("STATION", "Enter the training station.");
  if (required.has("SHIFT") && !(draft?.shift ?? sheet.shift ?? "").trim()) add("SHIFT", "Enter the training shift.");
  if (required.has("DESCRIPTION") && !(draft?.notes ?? sheet.notes).trim()) add("DESCRIPTION", "Enter the required training description or notes.");
  if (required.has("HOURS") && !((draft ? Number(draft.hours) : sheet.creditHours) > 0 || (validStart && validEnd))) {
    add("HOURS", "Enter credit hours or both actual start and end times.");
  }
  if (draft && sheet.trainingCategory === "EMS") {
    if (!draft.objectives.trim()) add("EMS_OBJECTIVES", "Enter the EMS training objectives.");
    if (!draft.narrative.trim()) add("EMS_NARRATIVE", "Enter the EMS training narrative.");
  }

  if (!sheet.roster.length) add("ROSTER", "Add at least one person to the training roster.");
  const unmarked = sheet.roster.filter((row) => row.attendance === "REGISTERED");
  if (unmarked.length) add("ATTENDANCE", `Mark attendance for ${names(unmarked)}.`);
  const present = sheet.roster.filter((row) => row.attendance === "PRESENT");

  for (const field of sheet.customFields.filter((field) => field.required)) {
    const missing = present.filter((row) => {
      const value = row.customValues?.[field.id];
      return value == null || value === "" || (field.appliesTo === "ROSTER" && field.type === "CHECKBOX" && value !== true);
    });
    if (missing.length) add(`CUSTOM_FIELD:${field.id}`, `Complete “${field.label}” for ${names(missing)}.`);
  }
  const gradeChecks = [
    ["WRITTEN_TEST", "written test", sheet.gradingConfig.writtenTestEnabled, "writtenScore", sheet.gradingConfig.writtenTestPassPercent],
    ["CCF_SCORE", "CCF", sheet.gradingConfig.ccfEnabled, "ccfScore", sheet.gradingConfig.ccfPassPercent],
  ] as const;
  for (const [code, label, enabled, field, threshold] of gradeChecks) {
    if (enabled !== true) continue;
    const missing = present.filter((row) => row[field] == null);
    if (missing.length) add(`${code}:MISSING`, `Record a ${label} score for ${names(missing)}.`);
    const below = threshold == null ? [] : present.filter((row) => row[field] != null && row[field]! < Number(threshold));
    if (below.length) add(`${code}:LOW`, `Review ${label} scores below ${threshold}% for ${names(below)}.`);
  }

  const skills = sheet.sections.flatMap(({ skills }) => skills).filter(({ required }) => required);
  const incomplete = present.filter((row) => skills.some((skill) =>
    !row.results.some((result) => result.requirementId === skill.id && result.result !== "NOT_EVALUATED"),
  ));
  if (incomplete.length) add("REQUIRED_SKILLS", `Finish required skill evaluations for ${names(incomplete)}.`);
  return blockers;
}

export function needsCorrectionNote(result: string, note: string): boolean {
  return (result === "FAIL" || result === "NEEDS_REMEDIATION") && !note.trim();
}
