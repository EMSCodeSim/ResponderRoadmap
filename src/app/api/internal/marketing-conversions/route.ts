import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { prisma } from "@/server/db";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const secret = process.env.MARKETING_REPORT_TOKEN;
  const supplied = req.headers.get("authorization") || "";
  const expected = "Bearer " + secret;
  const a = Buffer.from(supplied), b = Buffer.from(expected);
  if (!secret || secret.length < 32 || a.length !== b.length || !timingSafeEqual(a,b)) return new Response(null,{status:403});
  const days = Number(req.nextUrl.searchParams.get("days") || 30);
  if (![7,30,90].includes(days)) return new Response(null,{status:400});
  const since = new Date(Date.now()-days*86400000);
  const rows = await prisma.department.findMany({
    where:{createdAt:{gte:since},acquisitionSource:{not:null}},
    select:{acquisitionSource:true,plan:true,trainingClasses:{where:{status:"COMPLETE",instructorApprovedAt:{not:null}},select:{id:true},take:1}}
  });
  const totals = new Map<string,{source:string;registrations:number;activated:number;paidPlan:number}>();
  for(const row of rows){
    const source=row.acquisitionSource!;
    if(!/^(starter-kit-2027|ems-ce-planner-2027|rbc[.]responderroadmap[.]c[0-9]{1,16}[.](instagram|facebook|linkedin|youtube|tiktok)|rbc[.]personal_roadmap[.](instagram|facebook|linkedin|newsletter|classroom))$/.test(source)) continue;
    const item=totals.get(source)||{source,registrations:0,activated:0,paidPlan:0};
    item.registrations++;
    if(row.trainingClasses.length) item.activated++;
    if(["STATION","FOUNDING","DEPARTMENT"].includes(row.plan)) item.paidPlan++;
    totals.set(source,item);
  }
  return NextResponse.json({days,cohorts:Array.from(totals.values()),revenue:null},{headers:{"Cache-Control":"private, no-store"}});
}
