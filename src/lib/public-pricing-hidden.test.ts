import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const source = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), "utf8");

describe("public pricing is hidden during department testing", () => {
  it("does not render links, price tables, or structured offers on public entry points", () => {
    const landing = source("../app/landing.tsx");
    const register = source("../app/register/page.tsx");
    const home = source("../app/page.tsx");
    const ems = source("../app/ems-training-tracker/page.tsx");
    expect(landing).not.toContain('href="/pricing"');
    expect(landing).toContain('href="/register?source=homepage"');
    expect(register).not.toMatch(/DepartmentRates|department-pricing|annual pricing|showRates/);
    expect(register).toContain("Create a department account free for up to five active members");
    expect(register).toContain('Request department testing');
    expect(home).not.toContain('offers:');
    expect(ems).not.toContain('href: "/pricing"');
  });
  it("redirects old bookmarks and removes pricing from sitemap without changing internal plans", () => {
    expect(source("../app/pricing/page.tsx")).toContain('redirect("/register?source=pricing")');
    expect(source("../app/pricing/page.tsx")).not.toContain("DepartmentRates");
    expect(source("../app/sitemap.ts")).not.toContain("responderroadmap.com/pricing");
    expect(source("./pricing.ts")).toContain("activeMemberCapForPlan");
  });
});
