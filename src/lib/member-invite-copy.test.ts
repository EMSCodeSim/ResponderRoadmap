import { describe, expect, it } from "vitest";
import { departmentInviteText, personalInviteText } from "./member-invite-copy";

describe("copyable member invitations", () => {
  it("provides the same join code in the link and in readable text, with an approval reminder", () => {
    const draft = departmentInviteText("https://example.invalid", "Test Fire", "FD+22");
    const link = new URL(draft.split("\n")[2].replace("Join here: ", ""));
    expect(link.pathname).toBe("/join");
    expect(link.searchParams.get("code")).toBe("FD+22");
    expect(draft).toContain("Department join code: FD+22");
    expect(draft).toContain("A Training Officer will approve");
  });

  it("keeps a personal invitation separate from the department-wide join code", () => {
    const draft = personalInviteText("https://example.invalid", "Test Fire", "test/token", "member@example.invalid");
    expect(draft).toContain("https://example.invalid/invite/test%2Ftoken");
    expect(draft).toContain("using member@example.invalid");
    expect(draft).not.toContain("join code");
  });
});
