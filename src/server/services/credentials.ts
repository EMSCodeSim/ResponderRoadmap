import { prisma } from "@/server/db";
import { writeActivity, writeAudit, HttpError } from "@/server/http";
import { assertPermission, type AuthContext } from "@/server/permissions";
import { credentialStatus } from "@/lib/dates";
import type { VerificationStatus } from "@/lib/constants";

export async function listCredentials(
  ctx: AuthContext,
  filters: { window?: string; credential?: string; station?: string; shift?: string; memberId?: string } = {},
) {
  assertPermission(ctx, "credentials.read");
  if (ctx.role === "COMPANY_OFFICER" && !ctx.shift?.trim()) throw new HttpError(403, "A Company Officer must have an assigned shift to view crew certifications.");
  const records = await prisma.credential.findMany({
    where: {
      departmentId: ctx.departmentId,
      ...(filters.memberId ? { membershipId: filters.memberId } : {}),
      ...(filters.credential ? { credentialName: filters.credential } : {}),
      membership: {
        ...(filters.station ? { station: filters.station } : {}),
        ...(filters.shift ? { shift: filters.shift } : {}),
        ...(ctx.role === "COMPANY_OFFICER" ? { shift: ctx.shift ?? "", status: "ACTIVE" } : {}),
      },
    },
    include: { membership: { include: { user: true } }, credentialType: true },
    orderBy: [{ expirationDate: "asc" }, { credentialName: "asc" }],
  });

  const rows = records.map((record) => {
    const status = credentialStatus(record.expirationDate, undefined, record.doesNotExpire);
    return {
      id: record.id,
      memberId: record.membershipId,
      memberName: record.membership.displayName ?? record.membership.user.name,
      rank: record.membership.rank,
      station: record.membership.station,
      shift: record.membership.shift,
      credentialName: record.credentialName,
      issuer: record.issuer,
      credentialNumber: record.credentialNumber,
      issueDate: record.issueDate,
      expirationDate: record.expirationDate,
      doesNotExpire: record.doesNotExpire,
      verificationStatus: record.verificationStatus,
      attachmentUrl: record.attachmentUrl,
      notes: record.notes,
      source: record.source,
      sharedByMemberAt: record.sharedByMemberAt,
      isCustom: record.credentialType?.isCustom ?? false,
      ...status,
    };
  });

  const window = filters.window;
  const filtered = window
    ? rows.filter((row) => {
        if (window === "expired") return row.window === "expired";
        if (window === "current") return row.health === "current" && (row.window === "current" || row.window === "180");
        if (window === "missing") return row.window === "missing";
        if (window === "30") return ["7", "14", "30"].includes(row.window);
        if (window === "60") return ["7", "14", "30", "60"].includes(row.window);
        if (window === "90") return ["7", "14", "30", "60", "90"].includes(row.window);
        if (window === "180") return ["7", "14", "30", "60", "90", "180"].includes(row.window);
        if (window === "6months") return ["7", "14", "30", "60", "90", "180"].includes(row.window);
        return row.window === window;
      })
    : rows;

  const types = await prisma.credentialType.findMany({
    where: { departmentId: ctx.departmentId },
    orderBy: [{ isCustom: "asc" }, { name: "asc" }],
  });

  return { credentials: filtered, types };
}

export async function upsertCredential(
  ctx: AuthContext,
  input: {
    id?: string;
    membershipId: string;
    credentialName: string;
    issuer?: string;
    credentialNumber?: string | null;
    issueDate?: string | null;
    expirationDate?: string | null;
    doesNotExpire?: boolean;
    verificationStatus?: VerificationStatus;
    attachmentUrl?: string | null;
    notes?: string;
    credentialTypeId?: string | null;
  },
) {
  assertPermission(ctx, "credentials.write");
  const membership = await prisma.departmentMembership.findFirst({
    where: { id: input.membershipId, departmentId: ctx.departmentId },
    include: { user: true },
  });
  if (!membership) throw new HttpError(404, "Member not found.");
  if (typeof input.credentialName !== "string" || !input.credentialName.trim()) throw new HttpError(400, "Credential name is required.");
  if (!input.doesNotExpire && !input.expirationDate) throw new HttpError(400, "Add an expiration date or choose Does not expire.");
  if (input.expirationDate && Number.isNaN(new Date(input.expirationDate).getTime())) throw new HttpError(400, "Expiration date is invalid.");
  if (input.issueDate && Number.isNaN(new Date(input.issueDate).getTime())) throw new HttpError(400, "Issue date is invalid.");

  if (input.issueDate && input.expirationDate && !input.doesNotExpire && new Date(input.issueDate) > new Date(input.expirationDate)) {
    throw new HttpError(400, "Expiration cannot be before the issue date.");
  }
  if (input.credentialTypeId) {
    const type = await prisma.credentialType.findFirst({ where: { id: input.credentialTypeId, departmentId: ctx.departmentId }, select: { id: true } });
    if (!type) throw new HttpError(400, "Choose a credential type from this department.");
  }
  const existing = input.id ? await prisma.credential.findFirst({
    where: { id: input.id, departmentId: ctx.departmentId, membershipId: membership.id },
  }) : null;
  if (input.id && !existing) throw new HttpError(404, "Credential not found for this member.");
  if (existing?.source === "APP_SHARED") throw new HttpError(409, "This credential is shared from the member’s personal record.");

  const data = {
    membershipId: membership.id,
    departmentId: ctx.departmentId,
    credentialTypeId: input.credentialTypeId === undefined ? existing?.credentialTypeId ?? null : input.credentialTypeId || null,
    credentialName: input.credentialName.trim(),
    issuer: input.issuer?.trim() || "",
    credentialNumber: input.credentialNumber?.trim() || null,
    issueDate: input.issueDate ? new Date(input.issueDate) : null,
    expirationDate: input.doesNotExpire ? null : input.expirationDate ? new Date(input.expirationDate) : null,
    doesNotExpire: input.doesNotExpire === true,
    verificationStatus: input.verificationStatus ?? existing?.verificationStatus ?? "VERIFIED",
    attachmentUrl: input.attachmentUrl === undefined ? existing?.attachmentUrl ?? null : input.attachmentUrl || null,
    notes: input.notes === undefined ? existing?.notes ?? "" : input.notes?.trim() || "",
  };

  const record = input.id
    ? await prisma.credential.update({
        where: { id: input.id, departmentId: ctx.departmentId, membershipId: membership.id, source: { not: "APP_SHARED" } },
        data,
      })
    : await prisma.credential.create({ data });

  await writeAudit(ctx, input.id ? "credential.updated" : "credential.created", "Credential", record.id, {
    memberId: membership.id,
    name: record.credentialName,
  });
  await writeActivity(ctx.departmentId, input.id ? "CREDENTIAL_UPDATED" : "CREDENTIAL_UPLOADED", {
    userId: membership.userId,
    referenceId: record.id,
    metadata: { memberName: membership.displayName ?? membership.user.name, credential: record.credentialName, actorName: ctx.name },
  });
  return record;
}

/** Reviewed bulk import: existing active members only; every imported record requires verification. */
export async function importCredentials(ctx: AuthContext, raw: unknown) {
  assertPermission(ctx, "credentials.write");
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 100)
    throw new HttpError(400, "Select between 1 and 100 certification records.");
  type Row = { membershipId: string; credentialName: string; issuer?: string; credentialNumber?: string; issueDate?: string; expirationDate?: string; doesNotExpire?: boolean };
  const rows = raw as Row[];
  if (rows.some((row) => !row || typeof row.membershipId !== "string" || typeof row.credentialName !== "string"))
    throw new HttpError(400, "Each certificate needs a valid member and certification name.");
  const ids = [...new Set(rows.map((row) => row.membershipId))];
  const members = await prisma.departmentMembership.findMany({
    where: { id: { in: ids }, departmentId: ctx.departmentId, status: "ACTIVE" }, select: { id: true },
  });
  if (members.length !== ids.length) throw new HttpError(400, "An imported certificate has an invalid or inactive member.");
  const parseDate = (value?: string) => {
    if (!value) return null;
    if (typeof value !== "string") throw new HttpError(400, "Dates must use YYYY-MM-DD.");
    if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) throw new HttpError(400, "Dates must use YYYY-MM-DD.");
    const date = new Date(value + "T00:00:00.000Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value)
      throw new HttpError(400, "Invalid certification date.");
    return date;
  };
  const entries = rows.map((row) => {
    if (!row || typeof row.membershipId !== "string" || typeof row.credentialName !== "string" || !row.credentialName.trim())
      throw new HttpError(400, "Each certificate needs a member and certification name.");
    const issueDate = parseDate(row.issueDate);
    const expirationDate = row.doesNotExpire ? null : parseDate(row.expirationDate);
    if (issueDate && expirationDate && expirationDate < issueDate) throw new HttpError(400, "Expiration cannot precede issue date.");
    return {
      membershipId: row.membershipId, departmentId: ctx.departmentId,
      credentialName: row.credentialName.trim().slice(0, 180),
      issuer: String(row.issuer || "").trim().slice(0, 180),
      credentialNumber: String(row.credentialNumber || "").trim().slice(0, 120) || null,
      issueDate, expirationDate, doesNotExpire: row.doesNotExpire === true,
      verificationStatus: "UNVERIFIED", source: "DEPARTMENT",
      notes: "Imported from reviewed CSV. Verify against the original certificate.",
    };
  });
  const fingerprints = new Set<string>();
  for (const entry of entries) {
    const key = [entry.membershipId, entry.credentialName.toLowerCase(), entry.credentialNumber || "", entry.issueDate?.toISOString() || ""].join("|");
    if (fingerprints.has(key)) throw new HttpError(400, "Duplicate certification rows found. Remove duplicates before importing.");
    fingerprints.add(key);
  }
  const existing = await prisma.credential.findMany({
    where: { departmentId: ctx.departmentId, membershipId: { in: ids } },
    select: { membershipId: true, credentialName: true, credentialNumber: true, issueDate: true },
  });
  const duplicate = entries.some((entry) => existing.some((item) =>
    item.membershipId === entry.membershipId && item.credentialName.toLowerCase() === entry.credentialName.toLowerCase() &&
    (item.credentialNumber || "") === (entry.credentialNumber || "") &&
    (item.issueDate?.toISOString() || "") === (entry.issueDate?.toISOString() || "")));
  if (duplicate) throw new HttpError(409, "One or more certifications already exist. Review duplicates before importing.");
  const result = await prisma.credential.createMany({ data: entries });
  await writeAudit(ctx, "credential.bulk_imported", "Credential", ctx.departmentId, { count: result.count, verificationStatus: "UNVERIFIED" });
  return { imported: result.count, verificationStatus: "UNVERIFIED" };
}

export async function createCredentialType(ctx: AuthContext, input: { name: string; issuerDefault?: string; requiredForAll?: boolean; requiredRanks?: string[]; requiredPositions?: string[] }) {
  assertPermission(ctx, "credentials.write");
  const name = input.name.trim();
  if (!name) throw new HttpError(400, "Credential name is required.");
  const existing = await prisma.credentialType.findUnique({
    where: { departmentId_name: { departmentId: ctx.departmentId, name } },
  });
  if (existing) throw new HttpError(409, "That credential type already exists.");
  return prisma.credentialType.create({
    data: {
      departmentId: ctx.departmentId,
      name,
      issuerDefault: input.issuerDefault?.trim() || null,
      isCustom: true,
      requiredForAll: input.requiredForAll === true,
      requiredRanksJson: JSON.stringify(input.requiredRanks || []),
      requiredPositionsJson: JSON.stringify(input.requiredPositions || []),
    },
  });
}

export async function listCredentialTypes(ctx: AuthContext) {
  assertPermission(ctx, "credentials.read");
  return prisma.credentialType.findMany({
    where: { departmentId: ctx.departmentId },
    orderBy: [{ isCustom: "asc" }, { name: "asc" }],
  });
}

export async function listMyCredentials(ctx: AuthContext) {
  const [records, types] = await Promise.all([
    prisma.credential.findMany({
      where: { departmentId: ctx.departmentId, membershipId: ctx.membershipId },
      orderBy: [{ expirationDate: "asc" }, { credentialName: "asc" }],
    }),
    prisma.credentialType.findMany({
      where: { departmentId: ctx.departmentId },
      orderBy: [{ isCustom: "asc" }, { name: "asc" }],
    }),
  ]);
  return {
    credentials: records.map((record) => ({ ...record, ...credentialStatus(record.expirationDate, undefined, record.doesNotExpire) })),
    types,
  };
}

export async function upsertMyCredential(
  ctx: AuthContext,
  input: {
    id?: string;
    credentialName: string;
    issuer?: string;
    credentialNumber?: string | null;
    issueDate?: string | null;
    expirationDate?: string | null;
    doesNotExpire?: boolean;
    notes?: string;
    credentialTypeId?: string | null;
  },
) {
  const name = input.credentialName?.trim();
  if (!name) throw new HttpError(400, "Certification name is required.");
  if (!input.doesNotExpire && !input.expirationDate) throw new HttpError(400, "Add an expiration date or choose Does not expire.");
  if (input.expirationDate && Number.isNaN(new Date(input.expirationDate).getTime())) throw new HttpError(400, "Expiration date is invalid.");
  if (input.issueDate && Number.isNaN(new Date(input.issueDate).getTime())) throw new HttpError(400, "Issue date is invalid.");
  if (input.credentialTypeId) {
    const credentialType = await prisma.credentialType.findFirst({ where: { id: input.credentialTypeId, departmentId: ctx.departmentId }, select: { id: true } });
    if (!credentialType) throw new HttpError(400, "Choose a credential type from this department.");
  }
  if (input.id) {
    const existing = await prisma.credential.findFirst({ where: { id: input.id, departmentId: ctx.departmentId, membershipId: ctx.membershipId } });
    if (!existing) throw new HttpError(404, "Certification not found.");
  }
  const data = {
    membershipId: ctx.membershipId,
    departmentId: ctx.departmentId,
    credentialTypeId: input.credentialTypeId || null,
    credentialName: name,
    issuer: input.issuer?.trim() || "",
    credentialNumber: input.credentialNumber?.trim() || null,
    issueDate: input.issueDate ? new Date(input.issueDate) : null,
    expirationDate: input.doesNotExpire ? null : new Date(input.expirationDate as string),
    doesNotExpire: input.doesNotExpire === true,
    notes: input.notes?.trim() || "",
    verificationStatus: "PENDING",
    source: "MEMBER_ENTERED",
    sharedByMemberAt: new Date(),
  };
  const record = input.id
    ? await prisma.credential.update({ where: { id: input.id }, data })
    : await prisma.credential.create({ data });
  await writeAudit(ctx, input.id ? "credential.member_updated" : "credential.member_created", "Credential", record.id, { name });
  await writeActivity(ctx.departmentId, input.id ? "CREDENTIAL_UPDATED" : "CREDENTIAL_UPLOADED", {
    userId: ctx.userId,
    referenceId: record.id,
    metadata: { memberName: ctx.name, credential: name, actorName: ctx.name, source: "MEMBER_ENTERED" },
  });
  return record;
}


export async function updateCredentialTypeRequirements(
  ctx: AuthContext,
  id: string,
  input: { requiredForAll?: boolean; requiredRanks?: string[]; requiredPositions?: string[] },
) {
  assertPermission(ctx, "credentials.write");
  const existing = await prisma.credentialType.findFirst({ where: { id, departmentId: ctx.departmentId } });
  if (!existing) throw new HttpError(404, "Credential type not found.");
  const clean = (values?: string[]) => [...new Set((values || []).map((v) => v.trim()).filter(Boolean))];
  const updated = await prisma.credentialType.update({
    where: { id },
    data: {
      requiredForAll: input.requiredForAll === true,
      requiredRanksJson: JSON.stringify(clean(input.requiredRanks)),
      requiredPositionsJson: JSON.stringify(clean(input.requiredPositions)),
    },
  });
  await writeAudit(ctx, "credential.requirements.updated", "CredentialType", id, {
    name: updated.name,
    requiredForAll: updated.requiredForAll,
    requiredRanks: clean(input.requiredRanks),
    requiredPositions: clean(input.requiredPositions),
  });
  return updated;
}
