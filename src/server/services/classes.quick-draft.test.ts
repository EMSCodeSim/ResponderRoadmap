import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => {
  const classRow = {
    id: "class-1", departmentId: "dept-1", createdById: "instructor-1",
    title: "Drill", startsAt: new Date("2026-12-02T18:30:00.000Z"),
    status: "DRAFT", rmsStatus: "NOT_READY", roster: [], stations: [], proctors: [],
    checklistVersion: null, requiredFieldsJson: "[]",
  };
  return {
    classRow,
    create: vi.fn(async () => ({ id: classRow.id })),
    update: vi.fn(async () => ({ id: classRow.id })),
    findMember: vi.fn(async (_query: unknown): Promise<{ id: string } | null> => ({ id: "membership-1" })),
    findMembers: vi.fn(async (_query: unknown): Promise<unknown[]> => []),
  };
});

vi.mock("@/server/db", () => ({
  prisma: {
    taskBookTemplate: { findFirst: vi.fn(async () => ({ versions: [{ id: "attendance-only" }] })) },
    departmentMembership: { findFirst: fixture.findMember, findMany: fixture.findMembers },
    trainingClass: {
      create: fixture.create, update: fixture.update,
      findFirst: vi.fn(async () => fixture.classRow),
      findUnique: vi.fn(async () => fixture.classRow),
    },
  },
}));
vi.mock("@/server/http", () => ({
  HttpError: class HttpError extends Error { constructor(public status: number, message: string) { super(message); } },
  writeAudit: vi.fn(async () => {}),
  writeActivity: vi.fn(async () => {}),
}));

import type { AuthContext } from "@/server/permissions";
import { assignClassProctor, createClass, validateClassClosure } from "@/server/services/classes";

const instructor = { userId: "instructor-1", departmentId: "dept-1", role: "INSTRUCTOR", name: "Instructor" } as AuthContext;
const start = "2026-12-02T18:30:00.000Z";

describe("Quick Training draft boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.classRow.status = "DRAFT";
    fixture.classRow.rmsStatus = "NOT_READY";
    fixture.findMember.mockResolvedValue({ id: "membership-1" });
    fixture.findMembers.mockResolvedValue([]);
  });

  it("creates a title/start-only draft without QR, roster or proctors", async () => {
    await expect(createClass(instructor, { title: "Drill", startsAt: start }, { quickDraft: true })).resolves.toMatchObject({ id: "class-1", status: "DRAFT" });
    expect(fixture.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      title: "Drill", startsAt: new Date(start), status: "DRAFT",
      registrationToken: null, registrationEnabled: false,
      roster: { create: [] }, proctors: { create: [] },
      checklistVersionId: "attendance-only", createdById: "instructor-1",
    }) });
  });

  it("still supports an explicit QR choice and validates any supplied proctor", async () => {
    await createClass(instructor, { title: "Drill", startsAt: start, selfRegistration: true }, { quickDraft: true });
    expect(fixture.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      status: "DRAFT", registrationEnabled: true, registrationToken: expect.stringMatching(/^[a-f0-9]{64}$/),
    }) });
    fixture.create.mockClear();
    await expect(createClass(instructor, { title: "Drill", startsAt: start, proctorUserIds: ["other-dept"] }, { quickDraft: true })).rejects.toThrow("One or more proctors are invalid.");
    expect(fixture.create).not.toHaveBeenCalled();
  });

  it("keeps normal and mobile create validation and does not bypass create permissions", async () => {
    const untrusted = { title: "Drill", startsAt: start, quickDraft: true };
    await expect(createClass(instructor, untrusted)).rejects.toThrow("Add at least one student or enable QR self-registration.");
    await expect(createClass(instructor, { ...untrusted, selfRegistration: true })).rejects.toThrow("Assign at least one proctor.");
    await expect(createClass({ ...instructor, role: "EVALUATOR" }, untrusted, { quickDraft: true })).rejects.toMatchObject({ status: 403 });
    expect(fixture.create).not.toHaveBeenCalled();
  });

  it("blocks closeout for empty roster and missing proctor even when department fields are unset", async () => {
    const result = await validateClassClosure(instructor, "class-1");
    expect(result.canClose).toBe(false);
    expect(result.missing.map(entry => entry.code)).toEqual(expect.arrayContaining(["ROSTER", "INSTRUCTOR"]));
  });

  it("attaches an approved department proctor only while the sheet is open", async () => {
    await assignClassProctor(instructor, "class-1", { proctorUserId: "approved-proctor" });
    expect(fixture.findMember).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ departmentId: "dept-1", userId: "approved-proctor", status: "ACTIVE" }),
    }));
    expect(fixture.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "class-1", departmentId: "dept-1", status: { in: ["DRAFT", "ACTIVE"] }, rmsStatus: "NOT_READY" },
      data: { proctors: { upsert: { where: { classId_userId: { classId: "class-1", userId: "approved-proctor" } }, update: {}, create: { userId: "approved-proctor" } } } },
    }));
    fixture.update.mockClear();
    fixture.findMember.mockResolvedValue(null);
    await expect(assignClassProctor(instructor, "class-1", { proctorUserId: "other-dept" })).rejects.toMatchObject({ status: 400 });
    fixture.classRow.status = "COMPLETE";
    await expect(assignClassProctor(instructor, "class-1", { proctorUserId: "approved-proctor" })).rejects.toMatchObject({ status: 409 });
    expect(fixture.update).not.toHaveBeenCalled();
  });
});
