import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  fileURLToPath(new URL("../app/(portal)/settings/page.tsx", import.meta.url)),
  "utf8",
);

describe("organized department Admin tab", () => {
  it("shows the eight-card configuration center and keeps setup collapsible", () => {
    for (const label of ["Department settings", "People & access", "Training configuration", "Templates & libraries", "Training requirements", "Records management", "Reports & exports", "Audit & security"]) {
      expect(page).toContain(`title: "${label}"`);
    }
    expect(page).toContain("setupOpen");
    expect(page).toContain("<details");
    expect(page).toContain("showPersonalAccount");
    expect(page).not.toContain("Quick admin actions");
    expect(page).not.toContain("Needs admin attention");
  });

  it("links only to available configuration pages and the roles preview", () => {
    expect(page).toContain('href: "/training-sheet-templates/components"');
    expect(page).toContain('href: "/roles-permissions"');
    expect(page).not.toContain('title: "Content management"');
    expect(page).not.toContain('title: "Pending work overview"');
  });
});
