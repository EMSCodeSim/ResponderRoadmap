import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthContext } from "@/server/permissions";

const m = vi.hoisted(() => ({ find: vi.fn(), remove: vi.fn(), snapshot: vi.fn(), audit: vi.fn(), activity: vi.fn(), inbox: vi.fn() }));
vi.mock("@/server/db", () => {
  const tx = { trainingClass: { findFirst: m.find, deleteMany: m.remove }, trainingRecoveryItem: { create: m.snapshot },
    auditLog: { create: m.audit }, activityEvent: { deleteMany: m.activity }, inboxNotification: { deleteMany: m.inbox } };
  return { prisma: { $transaction: (fn: (client: typeof tx) => unknown) => fn(tx) } };
});
import { deleteTrainingCleanupItem } from "./training-cleanup";
import { isUnfinishedTrainingSheet } from "@/lib/unfinished-training-sheet";

const officer: AuthContext = { role: "TRAINING_OFFICER", userId: "officer-a", name: "Test officer", email: "to@example.test", membershipId: "membership-a", departmentId: "dept-a", departmentName: "Department A", rank: null };
const draft = { id: "sheet-a", title: "Practice", departmentId: "dept-a", status: "DRAFT", rmsStatus: "NOT_READY", instructorApprovedAt: null, rmsEnteredAt: null, updatedAt: new Date(2026, 11, 16), roster: [{ attendance: "PRESENT", skillResults: [{ id: "eval-a" }] }], proctors: [], stations: [] };

beforeEach(() => {
  vi.resetAllMocks();
  m.find.mockResolvedValue(draft);
  m.remove.mockResolvedValue({ count: 1 });
});

describe("Training Officer sheet removal", () => {
  it.each(["DRAFT", "ACTIVE"])("allows %s and saves the roster and results for recovery", async (status) => {
    m.find.mockResolvedValue({ ...draft, status });
    await expect(deleteTrainingCleanupItem(officer, "TRAINING_SHEET", draft.id)).resolves.toMatchObject({ removed: true });
    expect(m.find).toHaveBeenCalledWith(expect.objectContaining({ where: { id: draft.id, departmentId: officer.departmentId } }));
    const [create] = m.snapshot.mock.calls[0]!;
    expect(JSON.parse(create.data.snapshotJson).roster).toEqual(draft.roster);
    expect(create.data.expiresAt.getTime() - Date.now()).toBeGreaterThan(6.99 * 86_400_000);
    expect(m.audit).toHaveBeenCalledTimes(1);
    expect(m.remove).toHaveBeenCalledWith({ where: { id: draft.id, departmentId: officer.departmentId, updatedAt: draft.updatedAt, status: { in: ["DRAFT", "ACTIVE"] }, rmsStatus: "NOT_READY", instructorApprovedAt: null, rmsEnteredAt: null } });
  });

  it.each([{ status: "COMPLETE" }, { status: "CANCELLED" }, { instructorApprovedAt: new Date() }, { rmsStatus: "AWAITING_ENTRY" }, { rmsEnteredAt: new Date() }])("protects %j", async (fields) => {
    const record = { ...draft, ...fields };
    expect(isUnfinishedTrainingSheet(record)).toBe(false);
    m.find.mockResolvedValue(record);
    await expect(deleteTrainingCleanupItem(officer, "TRAINING_SHEET", draft.id)).rejects.toMatchObject({ status: 409 });
    expect(m.snapshot).not.toHaveBeenCalled();
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("rejects other roles and does not cross department boundaries", async () => {
    await expect(deleteTrainingCleanupItem({ ...officer, role: "INSTRUCTOR" }, "TRAINING_SHEET", draft.id)).rejects.toMatchObject({ status: 403 });
    expect(m.find).not.toHaveBeenCalled();
    m.find.mockResolvedValue(null);
    await expect(deleteTrainingCleanupItem(officer, "TRAINING_SHEET", "other-dept-id")).rejects.toMatchObject({ status: 404 });
    expect(m.remove).not.toHaveBeenCalled();
  });

  it("rejects a changed sheet, and preserves the existing separate admin cleanup", async () => {
    m.remove.mockResolvedValueOnce({ count: 0 });
    await expect(deleteTrainingCleanupItem(officer, "TRAINING_SHEET", draft.id)).rejects.toMatchObject({ status: 409 });
    m.find.mockResolvedValue({ ...draft, status: "COMPLETE" });
    await expect(deleteTrainingCleanupItem({ ...officer, role: "DEPARTMENT_ADMINISTRATOR" }, "TRAINING_SHEET", draft.id)).resolves.toMatchObject({ removed: true });
  });
});
