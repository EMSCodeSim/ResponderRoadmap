import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  fileURLToPath(new URL("../app/(portal)/classes/page.tsx", import.meta.url)),
  "utf8",
);

describe("Training Sheet library layout", () => {
  it("uses the Task Book-style card library and keeps closeout milestones visible", () => {
    expect(page).toContain('title="Department Training Sheets"');
    expect(page).toContain('aria-label="Training Sheet library summary"');
    expect(page).toContain('className="grid gap-4 lg:grid-cols-2"');
    expect(page).toContain("1 · Training");
    expect(page).toContain("2 · Instructor");
    expect(page).toContain("3 · RMS");
    expect(page).toContain("Print / RMS sheet");
    expect(page).not.toContain("min-w-[880px]");
  });
});

describe("Training Sheet and dashboard request states", () => {
  it("does not render Training Sheet counts or empty results until the request succeeds", () => {
    expect(page).toMatch(/libraryStatus === "loading"[\s\S]*Loading Training Sheets[\s\S]*libraryStatus === "error"[\s\S]*Retry Training Sheets[\s\S]*Training Sheet library summary[\s\S]*No Training Sheets yet/);
    expect(page).toMatch(/setRows\(await api<ClassRow\[\]>\("classes"\)\);\s*setLibraryStatus\("ready"\)/);
  });

  it("distinguishes loading, request failure, and genuinely empty dashboard data", () => {
    const dashboard = readFileSync(
      fileURLToPath(new URL("../app/(portal)/dashboard/page.tsx", import.meta.url)),
      "utf8",
    );
    expect(dashboard).toMatch(/Retry schedule[\s\S]*Loading scheduled training[\s\S]*No upcoming training is scheduled/);
    expect(dashboard).toMatch(/Retry training analysis[\s\S]*Loading training analysis[\s\S]*No clear training opportunities/);
    expect(dashboard).toMatch(/loaded && !loadError[\s\S]*shifts\.map/);
  });
});
