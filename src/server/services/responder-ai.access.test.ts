import { describe, expect, it } from "vitest";
import type { AuthContext } from "@/server/permissions";
import { answerResponderQuestion } from "@/server/services/responder-ai";

const baseContext = {
  userId: "user-1",
  email: "user@example.com",
  name: "User",
  departmentId: "department-1",
  departmentName: "Department",
  membershipId: "membership-1",
  rank: null,
} as const;

describe("Responder AI role access", () => {
  it.each(["MEMBER", "INSTRUCTOR", "EVALUATOR", "COMPANY_OFFICER"] as const)(
    "rejects %s before reading department records",
    async (role) => {
      await expect(answerResponderQuestion({ ...baseContext, role } as AuthContext, { question: "Who needs attention?" }))
        .rejects.toMatchObject({ status: 403 });
    },
  );
});
