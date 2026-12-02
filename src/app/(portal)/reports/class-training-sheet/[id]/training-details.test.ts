import React, { type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import ClassTrainingSheetPage from "./page";
import { formatTrainingSheetDetails } from "@/lib/training-sheet-report-details";

const mocked = vi.hoisted(() => ({ downloadCsv: vi.fn(), sheet: null as unknown }));

vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof React>();
  return { ...react, useEffect: vi.fn(), useState: () => [mocked.sheet, vi.fn()] };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ id: "class-1" }) }));
vi.mock("@/lib/api", () => ({ api: vi.fn(), downloadCsv: mocked.downloadCsv }));

const detailsBlock = (object: unknown) =>
  `[TRAINING SHEET DETAILS]\n${JSON.stringify(object)}\n[END TRAINING SHEET DETAILS]`;

describe("Training Sheet report notes", () => {
  it("reads every supported populated field, skips invalid and empty values, and preserves legacy notes", () => {
    const formatted = formatTrainingSheetDetails(`Before\n${detailsBlock({
      station: "Station 184", shift: "A", apparatus: "Engine 184", method: "Hands-on",
      evaluation: "Checklist", dayNight: "Day", instructors: "Lead instructor",
      objectives: "Objective one\nObjective two", resources: "Training manual",
      isoStandards: "Standard A", narrative: "Drill completed.",
      privateUnknown: "Not for this report",
    })}\nAfter`);
    expect(formatted.summary.map((detail) => detail.label)).toEqual([
      "Station", "Shift", "Apparatus used", "Training method", "Evaluation method", "Day / Night", "Instructors",
    ]);
    expect(formatted.description).toEqual([
      { label: "Objectives", value: "Objective one\nObjective two" },
      { label: "Narrative", value: "Drill completed." },
      { label: "Resources / links", value: "Training manual" },
      { label: "ISO standards", value: "Standard A" },
      { label: "Training description / notes", value: "Before\n\nAfter" },
    ]);
    expect(formatTrainingSheetDetails(detailsBlock({ station: "  ", shift: false, narrative: 123 })).description).toEqual([]);
    expect(formatTrainingSheetDetails(detailsBlock({ station: "  ", shift: false, narrative: 123 })).summary).toEqual([]);
  });

  it("keeps plain notes and does not expose malformed or truncated storage blocks", () => {
    for (const notes of ["Legacy note", "Legacy note\n[TRAINING SHEET DETAILS]\n{invalid"]) {
      expect(formatTrainingSheetDetails(notes)).toEqual({
        summary: [], description: [{ label: "Training description / notes", value: "Legacy note" }],
      });
    }
    expect(formatTrainingSheetDetails("Legacy note\n[TRAINING SHEET DETAILS]\n{invalid\n[END TRAINING SHEET DETAILS]\nLater note")).toEqual({
      summary: [], description: [{ label: "Training description / notes", value: "Legacy note\n\nLater note" }],
    });
  });
});

describe("Training Sheet report entry point", () => {
  beforeAll(() => vi.stubGlobal("React", React));
  afterAll(() => vi.unstubAllGlobals());

  it("prints clean class details and preserves the roster, station checklist, pass/fail and RMS CSV", () => {
    mocked.sheet = {
      generatedAt: "2026-12-02T15:00:00Z", department: { name: "Training Department" },
      training: {
        id: "class-1", title: "Weekly training", date: "2026-12-02T15:00:00Z", endsAt: null,
        location: "Training Center", category: "FIRE", classType: "GENERAL", status: "COMPLETE",
        instructor: "Lead instructor", creditHours: 2,
        notes: `Prior notes\n${detailsBlock({ station: "184", shift: "A", objectives: "Recognize a cue", narrative: "Session summary" })}`,
      },
      summary: { roster: 1, present: 1, absent: 0, excused: 0, unmarked: 0, departmentMemberHours: 2 },
      stations: [{ id: "station-1", title: "Training station", sections: [{ id: "section-1", title: "Skills", description: "", requirements: [{ id: "skill-1", title: "Document skill", description: "", instructions: "" }] }] }],
      customFields: [{ id: "field-1", label: "Roster code", type: "text", required: false }],
      rows: [{ enrollmentId: "student-1", memberName: "Training Student", station: "Roster station", shift: "B", attendance: "PRESENT", finalResult: "PASS", creditHours: 2, notes: "Member note", customValues: { "field-1": "ABC" } }],
    };
    const report = ClassTrainingSheetPage();
    const html = renderToStaticMarkup(report);
    const printStart = html.indexOf('<section class="hidden print:block">');
    expect(printStart).toBeGreaterThan(0);
    const printed = html.slice(printStart, html.indexOf('class="card no-print mt-4"', printStart));
    for (const content of [html.slice(0, printStart), printed]) {
      for (const value of ["Station</dt>", "184</dd>", "Shift</dt>", "A</dd>", "Objectives</dt>", "Recognize a cue", "Narrative</dt>", "Session summary", "Prior notes"]) {
        expect(content).toContain(value);
      }
      expect(content).not.toContain("[TRAINING SHEET DETAILS]");
      expect(content).not.toContain("[END TRAINING SHEET DETAILS]");
    }
    for (const value of ["Training Student", "Training station", "Document skill", ">Pass<", ">Fail<", "Instructor signature"]) expect(printed).toContain(value);
    expect(html).toContain("Member note");

    function findExport(nodes: ReactNode): (() => void) | undefined {
      for (const node of React.Children.toArray(nodes)) {
        if (!React.isValidElement(node)) continue;
        const { children, onClick, actions } = (node as ReactElement<{ children?: ReactNode; onClick?: () => void; actions?: ReactNode }>).props;
        if (children === "Export for RMS") return onClick;
        const nested = findExport(children) ?? findExport(actions);
        if (nested) return nested;
      }
    }
    const exportCsv = findExport(report);
    expect(exportCsv).toBeTypeOf("function");
    exportCsv?.();
    expect(mocked.downloadCsv).toHaveBeenCalledWith("training-sheet-class-1.csv", [expect.objectContaining({
      training_title: "Weekly training", member_name: "Training Student", station: "Roster station", shift: "B",
      result: "PASS", notes: "Member note", "Roster code": "ABC",
    })]);
    const rows = mocked.downloadCsv.mock.calls[0][1] as Array<Record<string, unknown>>;
    expect(Object.keys(rows[0])).toEqual([
      "training_title", "training_date", "start_time", "end_time", "category", "instructor", "location", "member_name",
      "rank", "station", "shift", "attendance", "credit_hours", "result", "notes", "Roster code",
    ]);
  });
});
