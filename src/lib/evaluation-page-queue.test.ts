import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("Evaluation queue entry points", () => {
  it("counts only actionable evaluation items and opens the same Needs Me view", () => {
    const dashboard = source("../app/(portal)/dashboard/page.tsx");
    const workQueue = source("../server/services/work-queue.ts");
    expect(workQueue).toContain('listSignOffQueue(ctx, { view: "needs_me", includeDashboardWaiting: officerView })');
    expect(dashboard).toMatch(/label="Evaluations needing me" value=\{workQueue\.items\.filter\(\(item\) => item\.kind === "EVALUATION"\)\.length\} href="\/evaluate\?view=needs_me"/);
  });

  it("waits for the requested view, with a distinct failure and retry", () => {
    const page = source("../app/(portal)/evaluate/page.tsx");
    expect(page).toContain("queueState?.key === queueKey");
    expect(page).toContain("return () => request.abort()");
    expect(page).toMatch(/queueError \? \([\s\S]*Try again[\s\S]*!queueReady \? \([\s\S]*Loading evaluations…[\s\S]*queue\.length === 0/);
  });
});
