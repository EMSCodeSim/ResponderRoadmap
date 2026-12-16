import { describe, expect, it } from "vitest";
import { documentationInputBlockers, needsCorrectionNote, trainingSheetApprovalBlockers, type CloseoutDraft } from "./training-sheet-approval";

const readySheet = {
  title: "Training",
  trainingCategory: "FIRE",
  startsAt: "2026-12-02T18:30:00.000Z",
  endsAt: "2026-12-02T19:30:00.000Z",
  location: "Training tower",
  station: "181",
  shift: "A",
  notes: "Training summary.",
  creditHours: 1,
  requiredFields: ["DATE", "END_TIME", "HOURS", "LOCATION", "STATION", "SHIFT", "DESCRIPTION"],
  proctors: [{ userId: "instructor" }],
  customFields: [{ id: "checked", label: "Acknowledgement", type: "CHECKBOX", required: true, appliesTo: "ROSTER" }],
  sections: [{ skills: [{ id: "required", required: true }, { id: "optional", required: false }] }],
  roster: [
    {
      name: "Present Member", attendance: "PRESENT", writtenScore: 90, ccfScore: 95, customValues: { checked: true },
      results: [{ requirementId: "required", result: "FAIL" }],
    },
    { name: "Excused Member", attendance: "EXCUSED", writtenScore: null, ccfScore: null, customValues: { checked: false }, results: [] },
  ],
  gradingConfig: { writtenTestEnabled: true, writtenTestPassPercent: 80, ccfEnabled: true, ccfPassPercent: 90 },
};
const draft: CloseoutDraft = {
  start: "2026-12-02T11:30", end: "2026-12-02T12:30", location: "Training tower", station: "181", shift: "A",
  hours: "", notes: "Training summary.", ceHours: [1],
};
const codes = (...args: Parameters<typeof trainingSheetApprovalBlockers>) => trainingSheetApprovalBlockers(...args).map((entry) => entry.code);

describe("Training Sheet approval readiness", () => {
  it("uses current draft documentation, even for an already populated record, while allowing a draft without an end time", () => {
    expect(codes(readySheet)).toEqual([]);
    expect(codes(readySheet, draft)).toEqual([]);
    const unfinished = { ...draft, end: "", location: "", station: "", shift: "", notes: "" };
    expect(documentationInputBlockers(unfinished)).toEqual([]);
    expect(codes(readySheet, unfinished)).toEqual(["END_TIME", "LOCATION", "STATION", "SHIFT", "DESCRIPTION", "HOURS"]);
  });

  it("checks date and duration and uses a single required description for EMS", () => {
    const sheet = { ...readySheet, trainingCategory: "EMS" };
    expect(codes(sheet, { ...draft, end: "2026-12-02T10:30", hours: "-1", ceHours: [14, 12], notes: "" }))
      .toEqual(expect.arrayContaining(["END_ORDER", "HOURS_RANGE", "CE_HOURS", "DESCRIPTION"]));
    expect(codes(sheet, { ...draft, ceHours: [0.2, 1] })).toEqual(expect.arrayContaining(["CE_INCREMENT", "CE_DURATION"]));
    expect(codes(sheet, { ...draft, start: "2026-02-30T11:52" })).toContain("DATE");
  });

  it("names members with missing attendance, incomplete skills, results or data and requires a proctor before approval", () => {
    const blocked = { ...readySheet, proctors: [], roster: [
      { ...readySheet.roster[0], customValues: { checked: false }, writtenScore: null, ccfScore: 70, results: [] },
      { ...readySheet.roster[1], name: "Unmarked Member", attendance: "REGISTERED" },
    ] };
    const entries = trainingSheetApprovalBlockers(blocked);
    expect(entries.map(({ code }) => code)).toEqual(["INSTRUCTOR", "ATTENDANCE", "CUSTOM_FIELD:checked", "WRITTEN_TEST:MISSING", "CCF_SCORE:LOW", "REQUIRED_SKILLS"]);
    expect(entries.find(({ code }) => code === "ATTENDANCE")?.message).toContain("Unmarked Member");
    expect(entries.find(({ code }) => code === "REQUIRED_SKILLS")?.message).toContain("Present Member");
    expect(codes({ ...readySheet, roster: [] })).toContain("ROSTER");
  });

  it("requires nonblank correction notes only for fail or remediation", () => {
    expect(needsCorrectionNote("FAIL", " ")).toBe(true);
    expect(needsCorrectionNote("NEEDS_REMEDIATION", "")).toBe(true);
    expect(needsCorrectionNote("FAIL", "Specific correction for this student")).toBe(false);
    expect(needsCorrectionNote("PASS", "")).toBe(false);
    expect(needsCorrectionNote("", "")).toBe(false);
  });
});
