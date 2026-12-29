import { prisma } from "@/server/db";
import { assertPermission, type AuthContext } from "@/server/permissions";
import { HttpError } from "@/server/http";
import { calculateIsoTrainingReadiness, isoLocalMonth, validIsoPeriod, type IsoTrainingReport, type IsoTrainingEvidence } from "@/lib/iso-training-readiness";

/** Department-only, read-only report. Never use client-supplied department or roster IDs. */
export async function isoTrainingReadinessReport(ctx: AuthContext, requestedPeriod?: string, now = new Date()): Promise<IsoTrainingReport> {
  assertPermission(ctx, "reports.read");
  const department = await prisma.department.findUnique({
    where: { id: ctx.departmentId }, select: { agencyType: true, timezone: true },
  });
  if (!department) throw new HttpError(404, "Department not found.");
  if (!["FIRE", "FIRE_EMS"].includes(department.agencyType)) return { applicable: false };
  const timezone = department.timezone || "UTC";
  const latestPeriod = isoLocalMonth(now, timezone);
  const period = requestedPeriod || latestPeriod;
  if (!validIsoPeriod(period, latestPeriod)) throw new HttpError(400, "Choose a valid period no later than the current month.");
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5));
  // UTC query padded by one day for time-zone boundaries. Exact local periods are applied below.
  const start = new Date(Date.UTC(year, 0, 0));
  const end = new Date(Math.min(Date.UTC(year, month, 2), now.getTime() + 1));
  const [members, removed] = await Promise.all([
    prisma.departmentMembership.findMany({
      where: { departmentId: ctx.departmentId, status: "ACTIVE" },
      select: { id: true, rank: true, position: true, shift: true, displayName: true, user: { select: { name: true } } },
    }),
    prisma.trainingRecoveryItem.findMany({
      where: { departmentId: ctx.departmentId, entityType: "TRAINING_SHEET", expiresAt: { gt: now } },
      select: { entityId: true },
    }),
  ]);
  const classes = members.length ? await prisma.trainingClass.findMany({
    where: {
      departmentId: ctx.departmentId, status: "COMPLETE", instructorApprovedAt: { not: null, lte: now },
      id: { notIn: removed.map(item => item.entityId) },
      startsAt: { gte: start, lt: end }, creditHours: { gt: 0 },
      trainingCategory: { in: ["COMPANY", "FACILITY", "HAZMAT", "OFFICER", "DRIVER"] },
      roster: { some: { attendance: "PRESENT", membership: { departmentId: ctx.departmentId, status: "ACTIVE" } } },
    },
    select: {
      id: true, startsAt: true, trainingCategory: true, creditHours: true,
      roster: { where: { attendance: "PRESENT", membership: { departmentId: ctx.departmentId, status: "ACTIVE" } }, select: { membershipId: true } },
    },
  }) : [];
  const evidence: IsoTrainingEvidence[] = classes.flatMap(training => training.roster.flatMap(enrollment =>
    enrollment.membershipId ? [{ classId: training.id, memberId: enrollment.membershipId, startsAt: training.startsAt, category: training.trainingCategory, hours: training.creditHours }] : []));
  const roster = members.map(member => ({
    id: member.id, name: member.displayName?.trim() || member.user.name, rank: member.rank, position: member.position, shift: member.shift,
  }));
  return { applicable: true, timezone, latestPeriod, ...calculateIsoTrainingReadiness(roster, evidence, period, timezone, now) };
}
