import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/db", () => ({ prisma: {
  department: { findUnique: vi.fn() },
  departmentMembership: { findMany: vi.fn() },
  trainingRecoveryItem: { findMany: vi.fn() },
  trainingClass: { findMany: vi.fn() },
} }));
import { prisma } from "@/server/db";
import { isoTrainingReadinessReport } from "./iso-training-readiness";
import type { AuthContext } from "@/server/permissions";

const ctx: AuthContext = { userId:"admin", email:"admin@example.test", name:"Admin", departmentId:"dept", departmentName:"Fire district", membershipId:"admin-id", role:"TRAINING_OFFICER", rank:null };
const now = new Date("2026-12-29T12:00:00Z");

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(prisma.department.findUnique).mockResolvedValue({ agencyType:"FIRE_EMS",timezone:"America/Denver" } as never);
  vi.mocked(prisma.departmentMembership.findMany).mockResolvedValue([{id:"a", rank:null, position:null,shift:"A",displayName:null,user:{name:"Alex"}}] as never);
  vi.mocked(prisma.trainingRecoveryItem.findMany).mockResolvedValue([{entityId:"removed"}] as never);
  vi.mocked(prisma.trainingClass.findMany).mockResolvedValue([{id:"approved",startsAt:new Date("2026-12-10T12:00:00Z"),trainingCategory:"COMPANY",creditHours:16,roster:[{membershipId:"a"},{membershipId:"guest-or-other"},{membershipId:null}]}] as never);
});

describe("ISO dashboard report authorization", () => {
  it("rejects members, instructors, evaluators and company officers before reading data", async () => {
    for (const role of ["MEMBER","INSTRUCTOR","EVALUATOR","COMPANY_OFFICER"] as const) {
      await expect(isoTrainingReadinessReport({...ctx,role},undefined,now)).rejects.toMatchObject({status:403});
    }
    expect(prisma.department.findUnique).not.toHaveBeenCalled();
    expect(prisma.trainingClass.findMany).not.toHaveBeenCalled();
  });
  it("scopes roster, class, approval, attendance and removed-sheet exclusion to the authenticated department", async () => {
    const result = await isoTrainingReadinessReport(ctx,"2026-12",now);
    expect(result).toMatchObject({applicable:true,summary:{members:1,companyMet:1,coreMet:0}});
    expect(prisma.departmentMembership.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{departmentId:"dept",status:"ACTIVE"}}));
    expect(prisma.trainingClass.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where:expect.objectContaining({departmentId:"dept",status:"COMPLETE",instructorApprovedAt:{not:null,lte:now},id:{notIn:["removed"]},creditHours:{gt:0},roster:{some:{attendance:"PRESENT",membership:{departmentId:"dept",status:"ACTIVE"}}}}),
      select:expect.objectContaining({roster:{where:{attendance:"PRESENT",membership:{departmentId:"dept",status:"ACTIVE"}},select:{membershipId:true}}}),
    }));
    expect(prisma.trainingRecoveryItem.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{departmentId:"dept",entityType:"TRAINING_SHEET",expiresAt:{gt:now}}}));
  });
  it("hides ISO dashboard for non-fire agencies and rejects future periods", async () => {
    vi.mocked(prisma.department.findUnique).mockResolvedValueOnce({agencyType:"EMS",timezone:"UTC"} as never);
    await expect(isoTrainingReadinessReport(ctx,undefined,now)).resolves.toEqual({applicable:false});
    expect(prisma.departmentMembership.findMany).not.toHaveBeenCalled();
    await expect(isoTrainingReadinessReport(ctx,"2027-01",now)).rejects.toMatchObject({status:400});
    expect(prisma.trainingClass.findMany).not.toHaveBeenCalled();
  });
});
