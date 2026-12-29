import { describe, expect, it } from "vitest";
import { calculateIsoTrainingReadiness, isoLocalMonth, validIsoPeriod, type IsoTrainingEvidence, type IsoRosterMember } from "./iso-training-readiness";
const members: IsoRosterMember[] = [
  { id:"a", name:"Alex", rank:"Firefighter", position:null, shift:"A" },
  { id:"b", name:"Blake", rank:"Engineer", position:null, shift:"B" },
  { id:"c", name:"Casey", rank:null, position:null, shift:null },
];
const at = (month: number) => new Date(Date.UTC(2026,month-1,15,18));
const now = new Date("2026-02-28T23:59:59Z");
function evidence(id: string, memberId: string, category: string, hours: number, month: number): IsoTrainingEvidence {
  return { classId:id, memberId, category, hours, startsAt:at(month) };
}

describe("ISO training target evidence", () => {
  it("includes zero-hour members and checks each month rather than annual averaging", () => {
    const result = calculateIsoTrainingReadiness(members, [
      evidence("1","a","COMPANY",16,1), evidence("2","a","COMPANY",16,2),
      evidence("3","a","FACILITY",18,2), evidence("4","a","HAZMAT",6,2),
      evidence("5","b","COMPANY",32,2), evidence("6","b","FACILITY",18,2),
      evidence("7","b","HAZMAT",3,1), evidence("8","b","HAZMAT",3,2),
      evidence("9","b","OFFICER",12,2), evidence("10","b","DRIVER",60,2),
    ], "2026-02", "America/Denver", now);
    expect(result.summary).toEqual({members:3,coreMet:1,companyMet:2,facilityMet:2,hazmatMet:1});
    const a=result.rows.find(row=>row.id==="a")!;
    const b=result.rows.find(row=>row.id==="b")!;
    const c=result.rows.find(row=>row.id==="c")!;
    expect(a.coreMet).toBe(true);
    expect(b.companyMonths.map(item=>item.met)).toEqual([false,true]);
    expect(b.hazmat).toMatchObject({actual:3,totalHours:6,remaining:3,met:false});
    expect(b).toMatchObject({coreMet:false,officerHours:12,driverHours:60});
    expect(c.company).toMatchObject({actual:0,remaining:16,met:false});
  });
  it("excludes unrelated, out-of-period, future, invalid and duplicated records", () => {
    const valid=evidence("1","a","COMPANY",4,2);
    const result=calculateIsoTrainingReadiness(members,[
      valid,valid,evidence("2","a","EMS",60,2),evidence("3","not-in-roster","COMPANY",60,2),
      evidence("4","a","COMPANY",60,3),evidence("5","a","COMPANY",NaN,2),
      evidence("6","a","COMPANY",-5,2),
      {...evidence("7","a","COMPANY",15,2),startsAt:new Date("2025-12-31T23:00:00Z")},
      {...evidence("8","a","COMPANY",2,2),startsAt:new Date("2026-02-28T23:00:00Z")},
    ], "2026-02", "America/Denver", new Date("2026-02-28T20:00:00Z"));
    expect(result.rows.find(row=>row.id==="a")!.company.actual).toBe(4);
  });
  it("uses department-local reporting dates at midnight boundaries", () => {
    const date = new Date("2026-02-01T06:30:00Z");
    expect(isoLocalMonth(date,"America/Denver")).toBe("2026-01");
    expect(isoLocalMonth(date,"UTC")).toBe("2026-02");
    const result=calculateIsoTrainingReadiness(members,[{classId:"1",memberId:"a",category:"COMPANY",hours:16,startsAt:date}], "2026-02","America/Denver",now);
    expect(result.rows.find(row=>row.id==="a")!.companyMonths.map(item=>item.actual)).toEqual([16,0]);
    expect(validIsoPeriod("2026-03","2026-02")).toBe(false);
    expect(validIsoPeriod("2026-2","2026-02")).toBe(false);
    expect(validIsoPeriod("2026-02","2026-02")).toBe(true);
  });
});
