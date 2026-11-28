import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  fileURLToPath(new URL("../app/(portal)/settings/page.tsx", import.meta.url)),
  "utf8",
);

describe("Admin configuration center attention placement", () => {
  it("does not duplicate Needs Attention from Home inside Admin", () => {
    expect(page).not.toContain("missingExpirationDates");
    expect(page).not.toContain("approvalItems");
    expect(page).not.toContain("Needs admin attention");
  });
});
