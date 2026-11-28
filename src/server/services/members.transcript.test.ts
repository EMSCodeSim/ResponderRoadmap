import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ prisma: {
  departmentMembership: { findFirst: vi.fn() },
  trainingClass: { findMany: vi.fn() },
  trainingRecoveryItem: { findMany: vi.fn() },
  trainingSheetComponentTemplate: { findMany: vi.fn() },
  trainingExpectation: { findMany: vi.fn() },
} }));

import { prisma } from "@/server/db";
import { getMemberTrainingHistory } from "@/server/services/members";
import type { AuthContext } from "@/server/permissions";

const ctx = { userId: "admin", email: "admin@example.com", name: "Admin", departmentId: "dept-1", departmentName: "Station 1", membershipId: "admin-membership", role: "TRAINING_OFFICER", rank: null } as AuthContext;
const date = new Date("2026-04-15T18:00:00.000Z");

beforeEach(() => vi.resetAllMocks());

describe("member transcript calculations", () => {
  it("counts only completed, present, non-removed records and rejects excessive historical CE", async () => {
    vi.mocked(prisma.departmentMembership.findFirst).mockResolvedValue({ id: "member-1", rank: null, position: null, user: { name: "Member One" }, department: { name: "Station 1" } } as never);
    vi.mocked(prisma.trainingRecoveryItem.findMany).mockResolvedValue([{ entityId: "deleted-class" }] as never);
    vi.mocked(prisma.trainingSheetComponentTemplate.findMany).mockResolvedValue([{ name: "Department CE", dataJson: JSON.stringify({ ceGroups: [{ name: "EMS", categories: ["Cardiology"] }, { name: "Fire", categories: ["Fire Tactics"] }] }) }] as never);
    vi.mocked(prisma.trainingExpectation.findMany).mockResolvedValue([] as never);
    const summaryRows = [
      { id: "class-1", title: "Airway Lab", startsAt: date, endsAt: new Date(date.getTime() + 2 * 3_600_000), creditHours: 2, trainingCategory: "EMS", ceCreditsJson: JSON.stringify([{ category: "EMS — Cardiology", hours: 1 }]) },
      { id: "class-2", title: "Fire Drill", startsAt: new Date(date.getTime() - 86_400_000), endsAt: null, creditHours: 1, trainingCategory: "Fire", ceCreditsJson: JSON.stringify([{ category: "Fire Tactics", hours: 1.5 }]) },
    ];
    vi.mocked(prisma.trainingClass.findMany).mockResolvedValueOnce(summaryRows as never).mockResolvedValueOnce([
      { ...summaryRows[0], createdBy: { name: "Creator" }, proctors: [{ user: { name: "Instructor A" } }], roster: [{ attendance: "PRESENT", finalResult: "PASS", writtenScore: 90, ccfScore: null, skillResults: [{ requirement: { title: "Airway management" }, result: "PASS", evaluator: { name: "Evaluator A" }, evaluatedAt: date }] }] },
      { ...summaryRows[1], createdBy: { name: "Creator" }, proctors: [], roster: [{ attendance: "PRESENT", finalResult: "PASS", writtenScore: null, ccfScore: null, skillResults: [] }] },
    ] as never);

    const result = await getMemberTrainingHistory(ctx, "member-1", { start: "2026-01-01", end: "2026-12-31", limit: "1" });
    expect(result.summary.totalTrainingHours).toBe(3);
    expect(result.summary.completedClasses).toBe(2);
    expect(result.summary.totalCeHours).toBe(1);
    expect(result.summary.byCeGroup).toContainEqual({ name: "EMS", hours: 1 });
    expect(result.discrepancies).toContainEqual(expect.objectContaining({ classId: "class-2" }));
    expect(result.records).toHaveLength(1);
    expect(result.records[0]).toMatchObject({ title: "Airway Lab", instructors: "Instructor A", attendance: "PRESENT", finalResult: "PASS" });
    expect(result.records[0].evaluations[0]).toMatchObject({ title: "Airway management", evaluator: "Evaluator A" });
    expect(result.nextCursor).toBe("class-1");
    const query = vi.mocked(prisma.trainingClass.findMany).mock.calls[0][0] as { where: Record<string, unknown> };
    expect(query.where).toMatchObject({ departmentId: "dept-1", status: "COMPLETE", startsAt: { gte: new Date("2026-01-01T00:00:00.000Z"), lte: new Date("2026-12-31T23:59:59.999Z") }, roster: { some: { membershipId: "member-1", attendance: "PRESENT" } }, id: { notIn: ["deleted-class"] } });
  });

  it("requires ownership or member-read access and keeps department isolation", async () => {
    await expect(getMemberTrainingHistory({ ...ctx, departmentId: "other-department" }, "member-1")).rejects.toThrow("Member not found");
    expect(prisma.departmentMembership.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "member-1", departmentId: "other-department" } }));
  });
});
