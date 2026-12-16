import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(), updateMember: vi.fn(), updateUser: vi.fn(), credentialLookup: vi.fn(),
  credentialTypeLookup: vi.fn(), credentialCreate: vi.fn(), credentialUpdate: vi.fn(),
  audit: vi.fn(), activity: vi.fn(),
}));

vi.mock("@/server/db", () => {
  const tx = { departmentMembership: { findFirst: mocks.lookup, update: mocks.updateMember }, user: { update: mocks.updateUser } };
  return { prisma: {
    ...tx, $transaction: (operation: (client: typeof tx) => unknown) => operation(tx),
    credential: { findFirst: mocks.credentialLookup, create: mocks.credentialCreate, update: mocks.credentialUpdate },
    credentialType: { findFirst: mocks.credentialTypeLookup },
    auditLog: { create: mocks.audit }, activityEvent: { create: mocks.activity },
  } };
});
vi.mock("@/server/services/free-plan", () => ({ assertFreeCapacity: vi.fn() }));

import type { AuthContext } from "@/server/permissions";
import { summarizeMember, updateMember } from "./members";
import { upsertCredential } from "./credentials";

const ctx: AuthContext = {
  userId: "admin", email: "admin@example.test", name: "Admin", departmentId: "dept-a",
  departmentName: "Test Department", membershipId: "admin-membership", role: "DEPARTMENT_ADMINISTRATOR", rank: null,
};
const member = {
  id: "member-a", userId: "u", displayName: null, rank: "Firefighter", role: "MEMBER", status: "ACTIVE",
  position: null, station: null, shift: null, employeeNumber: null, joinedAt: new Date(0),
  user: { id: "u", name: "Jordan Avery", email: "jordan@example.test", phone: null }, assignments: [], credentials: [],
};
const cert = { membershipId: member.id, credentialName: "Fire Officer I", issueDate: "2026-12-01", doesNotExpire: true };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.lookup.mockResolvedValue(member);
  mocks.updateMember.mockImplementation(async ({ data }) => ({ ...member, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) }));
  mocks.credentialCreate.mockImplementation(async ({ data }) => ({ ...data, id: "cert-a" }));
  mocks.credentialUpdate.mockImplementation(async ({ data }) => ({ ...data, id: "cert-a" }));
});

describe("department admin member management", () => {
  it("changes the roster name and rank on the membership, not the account", async () => {
    const updated = await updateMember(ctx, member.id, { displayName: " Jordan Rivera ", rank: "Captain" });
    expect(mocks.lookup).toHaveBeenCalledWith({ where: { id: member.id, departmentId: ctx.departmentId } });
    expect(updated).toMatchObject({ displayName: "Jordan Rivera", rank: "Captain", role: "MEMBER" });
    expect(summarizeMember({ ...member, displayName: updated.displayName }, null).name).toBe("Jordan Rivera");
    expect(summarizeMember(member, null).name).toBe("Jordan Avery");
    expect(mocks.updateUser).not.toHaveBeenCalled();
    expect(mocks.audit).toHaveBeenCalledTimes(1);
  });

  it("lets admins clear the override and rejects edits to another department's member", async () => {
    expect(await updateMember(ctx, member.id, { displayName: "  " })).toMatchObject({ displayName: null });
    mocks.lookup.mockResolvedValueOnce(null);
    await expect(updateMember(ctx, "outside", { rank: "Captain" })).rejects.toMatchObject({ status: 404 });
    expect(mocks.updateMember).toHaveBeenCalledTimes(1);
  });

  it("keeps member and certification edit permissions unchanged", async () => {
    const nonAdmin = { ...ctx, role: "MEMBER" } as const;
    await expect(updateMember(nonAdmin, member.id, { displayName: "Unauthorized" })).rejects.toMatchObject({ status: 403 });
    await expect(upsertCredential(nonAdmin, cert)).rejects.toMatchObject({ status: 403 });
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("adds a certification for the selected member and preserves metadata when editing", async () => {
    await expect(upsertCredential(ctx, cert)).resolves.toMatchObject({ departmentId: ctx.departmentId, membershipId: member.id, expirationDate: null });
    mocks.credentialLookup.mockResolvedValue({ source: "DEPARTMENT", verificationStatus: "PENDING", attachmentUrl: "https://example.test/certificate", notes: "Keep this note" });
    await expect(upsertCredential(ctx, { ...cert, id: "cert-a", issuer: "State Board" })).resolves.toMatchObject({ issuer: "State Board", verificationStatus: "PENDING", attachmentUrl: "https://example.test/certificate", notes: "Keep this note" });
    expect(mocks.credentialUpdate).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ id: "cert-a", departmentId: ctx.departmentId, membershipId: member.id }) }));
  });

  it("does not edit a credential outside the selected membership or one shared by a member", async () => {
    mocks.credentialLookup.mockResolvedValueOnce(null).mockResolvedValueOnce({ source: "APP_SHARED" });
    await expect(upsertCredential(ctx, { ...cert, id: "outside" })).rejects.toMatchObject({ status: 404 });
    expect(mocks.credentialLookup).toHaveBeenCalledWith({ where: { id: "outside", departmentId: ctx.departmentId, membershipId: member.id } });
    await expect(upsertCredential(ctx, { ...cert, id: "shared" })).rejects.toMatchObject({ status: 409 });
    expect(mocks.credentialUpdate).not.toHaveBeenCalled();
  });
});
