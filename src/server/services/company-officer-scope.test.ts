import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ prisma: {
  departmentMembership: { findFirst: vi.fn(), findMany: vi.fn() },
  activityEvent: { groupBy: vi.fn() },
  trainingClass: { findMany: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
  credential: { findMany: vi.fn() },
  credentialType: { findMany: vi.fn() },
  trainingRecoveryItem: { findMany: vi.fn() },
  trainingSheetComponentTemplate: { findMany: vi.fn() },
  trainingExpectation: { findMany: vi.fn() },
} }));
vi.mock("@/server/services/free-plan", () => ({ assertFreeCapacity: vi.fn() }));

import { prisma } from "@/server/db";
import { listMembers, getMember, getMemberTrainingHistory } from "@/server/services/members";
import { listCredentials } from "@/server/services/credentials";
import { listClasses, getClass } from "@/server/services/classes";
import type { AuthContext } from "@/server/permissions";

const ctx = { userId: "officer-user", email: "officer@example.com", name: "Officer", departmentId: "dept-A", departmentName: "Station A", membershipId: "officer-membership", role: "COMPANY_OFFICER", rank: "Captain", shift: "A" } as AuthContext;

beforeEach(() => vi.resetAllMocks());

describe("Company Officer department and shift isolation", () => {
  it("rejects roster reads when the officer has no assigned shift", async () => {
    await expect(listMembers({ ...ctx, shift: null }, {})).rejects.toThrow("assigned shift");
    expect(prisma.departmentMembership.findMany).not.toHaveBeenCalled();
  });

  it("forces member roster queries to the officer's shift", async () => {
    vi.mocked(prisma.departmentMembership.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.activityEvent.groupBy).mockResolvedValue([] as never);
    vi.mocked(prisma.trainingClass.findMany).mockResolvedValue([] as never);
    await listMembers(ctx, { shift: "B" });
    expect(prisma.departmentMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { departmentId: "dept-A", shift: "A", status: "ACTIVE" } }));
  });

  it("returns not found for a member in another shift and scopes the lookup", async () => {
    vi.mocked(prisma.departmentMembership.findFirst).mockResolvedValue(null as never);
    await expect(getMember(ctx, "member-B")).rejects.toThrow("Member not found");
    expect(prisma.departmentMembership.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "member-B", departmentId: "dept-A", shift: "A" } }));
  });

  it("prevents cross-shift transcript requests", async () => {
    vi.mocked(prisma.departmentMembership.findFirst).mockResolvedValue(null as never);
    await expect(getMemberTrainingHistory(ctx, "member-B")).rejects.toThrow("Member not found");
    expect(prisma.departmentMembership.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "member-B", departmentId: "dept-A", shift: "A" } }));
  });

  it("does not let a shift query parameter override the officer's credential scope", async () => {
    vi.mocked(prisma.credential.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.credentialType.findMany).mockResolvedValue([] as never);
    await listCredentials(ctx, { shift: "B" });
    expect(prisma.credential.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ membership: { shift: "A", status: "ACTIVE" } }) }));
  });

  it("limits Training Sheet lists and direct record access to the assigned shift", async () => {
    vi.mocked(prisma.trainingClass.findMany).mockResolvedValue([] as never);
    await listClasses(ctx);
    expect(prisma.trainingClass.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ departmentId: "dept-A", shift: "A" }) }));

    vi.mocked(prisma.trainingClass.findFirst).mockResolvedValue(null as never);
    await expect(getClass(ctx, "class-B")).rejects.toThrow("Class not found");
    expect(prisma.trainingClass.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "class-B", departmentId: "dept-A", shift: "A" } }));
  });
});
