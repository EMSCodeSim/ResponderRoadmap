import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ findMany: vi.fn(), findFirst: vi.fn() }));
vi.mock("@/server/db", () => ({ prisma: { trainingSheetComponentTemplate: fixture } }));
import { standardGradingSystems } from "@/lib/training-grading-starters";
import { listTrainingSheetComponents, resolveTrainingGradingComponent } from "./training-sheet-components";
import type { AuthContext } from "@/server/permissions";

const ctx = { departmentId: "dept-a", role: "TRAINING_OFFICER" } as AuthContext;

describe("standard training grading systems", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    fixture.findMany.mockResolvedValue([]);
    fixture.findFirst.mockResolvedValue(null);
  });

  it("offers the five standard systems to a department without writing any records", async () => {
    const rows = await listTrainingSheetComponents(ctx);
    expect(rows.map(({ name }) => name)).toEqual([
      "Pass/Fail (standard)", "Percentage (standard)", "Letter Grade (standard)", "1 to 10 (standard)", "CPR Grading (standard)",
    ]);
    expect(fixture.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { departmentId: "dept-a", archived: false } }));
  });

  it("matches the saved scale, required fields, and lack of an automatic CPR cutoff", async () => {
    const byKey = new Map(standardGradingSystems().map(({ id, data }) => [id.split(":")[1], data]));
    const fields = (key: string) => byKey.get(key)?.customFields.map(({ type, required }) => [type, required]);
    expect(fields("pass-fail")).toEqual([["PASS_FAIL", true]]);
    expect(fields("percentage")).toEqual([["PERCENT", true], ["PASS_FAIL", true]]);
    expect(fields("letter")).toEqual([["LETTER_GRADE", true]]);
    expect(fields("one-to-ten")).toEqual([["SCORE_1_10", true], ["PASS_FAIL", true]]);
    expect(fields("cpr")).toEqual([["PERCENT", true], ["PERCENT", false]]);
    const cpr = await resolveTrainingGradingComponent("dept-a", "standard-grading:cpr");
    expect(JSON.parse(cpr?.dataJson || "{}").gradingConfig).toMatchObject({ writtenTestEnabled: false, ccfEnabled: false });
    expect(fixture.findFirst).not.toHaveBeenCalled();
  });

  it("keeps a department's same-name copy and restricts lookups by owner, kind and active status", async () => {
    const local = { id: "local", name: "Percentage", kind: "GRADING", dataJson: '{"customFields":[]}', archived: false, revision: 4 };
    fixture.findMany.mockResolvedValue([local]);
    fixture.findFirst.mockResolvedValueOnce(local);
    const rows = await listTrainingSheetComponents(ctx);
    expect(rows[0]).toMatchObject({ id: "local", name: "Percentage", revision: 4 });
    expect(rows).toContainEqual(expect.objectContaining({ id: "standard-grading:percentage" }));
    expect(await resolveTrainingGradingComponent("dept-a", "local")).toMatchObject({ id: "local" });
    expect(fixture.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "local", departmentId: "dept-a", kind: "GRADING", archived: false } }));
    expect(await resolveTrainingGradingComponent("dept-b", "local")).toBeNull();
    expect(await resolveTrainingGradingComponent("dept-a", "standard-grading:unknown")).toBeNull();
  });

  it("does not expose a department component list to members", async () => {
    await expect(listTrainingSheetComponents({ ...ctx, role: "MEMBER" })).rejects.toThrow();
    expect(fixture.findMany).not.toHaveBeenCalled();
  });
});
