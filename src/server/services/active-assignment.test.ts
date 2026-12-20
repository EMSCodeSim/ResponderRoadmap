import { expect, it, vi } from "vitest";
import type { AuthContext } from "@/server/permissions";
import { listAssignments, listSignOffQueue } from "./assignments";
import { listTaskBooks } from "./taskbooks";

const queries = vi.hoisted(() => ({
  assignments: vi.fn().mockResolvedValue([]),
  templates: vi.fn().mockResolvedValue([]),
  completions: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/server/db", () => ({ prisma: {
  departmentMembership: { findFirst: vi.fn().mockResolvedValue({ id: "officer" }) },
  department: { findUnique: vi.fn().mockResolvedValue(null) },
  taskBookAssignment: { findMany: queries.assignments },
  taskBookTemplate: { findMany: queries.templates },
  requirementCompletion: { findMany: queries.completions },
} }));

const ctx: AuthContext = {
  departmentId: "dept", departmentName: "Test", userId: "u", membershipId: "officer",
  role: "TRAINING_OFFICER", name: "Officer", email: "officer@example.test", rank: null,
};
const scope = { departmentId: "dept", membership: { status: "ACTIVE" } };

it("limits department work and pending reviews to active assignees", async () => {
  await listAssignments(ctx);
  await listSignOffQueue(ctx);
  expect(queries.assignments.mock.calls[0][0].where).toMatchObject(scope);
  expect(queries.completions.mock.calls[0][0].where.assignment).toMatchObject(scope);
});

it("retains the member's own assignment scope", async () => {
  await listAssignments({ ...ctx, role: "MEMBER", membershipId: "self" });
  expect(queries.assignments.mock.lastCall?.[0].where).toMatchObject({ ...scope, membershipId: "self" });
});

it.each(["TASK_BOOK", "ASSIGNMENT"])("filters %s totals by membership before counting", async (kind) => {
  await listTaskBooks(ctx, { kind });
  const query = queries.templates.mock.lastCall?.[0];
  expect(query.where.departmentId).toBe(ctx.departmentId);
  expect(query.include.versions.include.assignments.where).toMatchObject({ membership: { status: "ACTIVE" } });
});
