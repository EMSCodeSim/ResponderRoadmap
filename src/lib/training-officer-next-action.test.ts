import { describe, expect, it } from "vitest";
import { trainingOfficerNextAction } from "./training-officer-next-action";

const now = new Date("2026-12-16T18:00:00Z");
const sheet = {
  id: "sheet-1", title: "Pump drill", status: "ACTIVE", rmsStatus: "NOT_READY",
  startsAt: new Date("2026-12-16T16:00:00Z"), endsAt: null, instructorApprovedAt: null,
  createdById: "officer", createdBy: { name: "Officer" }, proctors: [],
  roster: [{ attendance: "REGISTERED" }, { attendance: "REGISTERED" }, { attendance: "PRESENT" }],
};

describe("Training Officer next actions", () => {
  it("counts unmarked attendance and links straight to the roster", () => {
    expect(trainingOfficerNextAction(sheet, "officer", now)).toMatchObject({
      waiting: false, owner: "You", reason: "2 attendance marks missing", href: "/classes/sheet-1#training-roster",
    });
  });

  it("puts another person's sheet in waiting even if the officer has oversight access", () => {
    expect(trainingOfficerNextAction({ ...sheet, createdById: "other", proctors: [{ userId: "instructor", user: { name: "Instructor Green" } }] }, "officer", now))
      .toMatchObject({ waiting: true, owner: "Instructor Green", actionLabel: "Open sheet" });
  });

  it("makes approved RMS handoff actionable even if a different person taught it", () => {
    expect(trainingOfficerNextAction({ ...sheet, status: "COMPLETE", rmsStatus: "AWAITING_ENTRY", createdById: "other" }, "officer", now))
      .toMatchObject({ waiting: false, kind: "RMS_ENTRY", reason: "Approved and ready for RMS entry", href: "/classes/sheet-1#training-next-action" });
  });

  it("does not list cancelled, archived, already-entered, or not-yet-due drafts", () => {
    expect(trainingOfficerNextAction({ ...sheet, status: "CANCELLED" }, "officer", now)).toBeNull();
    expect(trainingOfficerNextAction({ ...sheet, status: "ARCHIVED" }, "officer", now)).toBeNull();
    expect(trainingOfficerNextAction({ ...sheet, rmsStatus: "RMS_ENTERED" }, "officer", now)).toBeNull();
    expect(trainingOfficerNextAction({ ...sheet, status: "DRAFT", startsAt: new Date("2026-12-17T18:00:00Z") }, "officer", now)).toBeNull();
  });
});
