import { describe, expect, it } from "vitest";
import { hasPermission, rolePermissionPreview, type AuthContext } from "@/server/permissions";

const companyOfficer = { userId: "u1", email: "officer@example.com", name: "Officer", departmentId: "dept-1", departmentName: "Station", membershipId: "m1", role: "COMPANY_OFFICER", rank: "Captain", shift: "A" } as AuthContext;

describe("Company Officer permissions", () => {
  it("allows read access needed for assigned-shift crew oversight only", () => {
    for (const permission of ["dashboard.read", "members.read", "taskbooks.read", "classes.read", "credentials.read"] as const) {
      expect(hasPermission("COMPANY_OFFICER", permission)).toBe(true);
    }
    for (const permission of ["roles.write", "members.write", "assignments.write", "signoff.review", "credentials.write", "reports.read", "department.write", "invitations.write", "classes.write"] as const) {
      expect(hasPermission("COMPANY_OFFICER", permission)).toBe(false);
    }
  });

  it("previews the actual server permission map for all six roles", () => {
    const roles = rolePermissionPreview(companyOfficer);
    expect(roles.map((row) => row.role)).toEqual(["MEMBER", "INSTRUCTOR", "EVALUATOR", "COMPANY_OFFICER", "TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"]);
    expect(roles.find((row) => row.role === "COMPANY_OFFICER")?.permissions).toContain("members.read");
    expect(roles.find((row) => row.role === "COMPANY_OFFICER")?.permissions).not.toContain("roles.write");
  });
});
