"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Check, Download, QrCode, RefreshCw, Upload, UserPlus, X } from "lucide-react";
import { CopyInviteText } from "@/components/CopyInviteText";
import { departmentInviteText, personalInviteText } from "@/lib/member-invite-copy";
import { api, ApiError } from "@/lib/api";
import { enrollmentCsvTemplate, parseEnrollmentCsv, type EnrollmentCsvRow } from "@/lib/enrollment";
import { ROLE_LABELS, type Role } from "@/lib/constants";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Select } from "@/components/ui";

type Delivery = { status: "SENT" | "NOT_CONFIGURED" | "NO_EMAIL" | "FAILED" | "MANUAL"; message: string };
type Invitation = {
  id: string;
  email: string | null;
  token: string;
  role: Role;
  rank: string | null;
  station: string | null;
  shift: string | null;
  status: string;
  createdAt: string;
  expiresAt: string;
  invitedByName: string;
};
type PendingMember = {
  id: string;
  name: string;
  email: string;
  role: Role;
  rank: string | null;
  station: string | null;
  shift: string | null;
  joinedAt: string;
};
type EnrollmentData = {
  department: { id: string; name: string; joinCode: string; requireApproval: boolean };
  invitations: Invitation[];
  pendingMembers: PendingMember[];
};

const emptyInvite = { email: "", role: "MEMBER" as Role, rank: "", station: "", shift: "" };

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function invitationTone(status: string, expiresAt: string) {
  if (status === "ACCEPTED") return "current" as const;
  if (status === "REVOKED") return "neutral" as const;
  if (new Date(expiresAt).getTime() < Date.now()) return "danger" as const;
  return "warn" as const;
}

export default function EnrollmentPage() {
  const [data, setData] = useState<EnrollmentData | null>(null);
  const [invite, setInvite] = useState(emptyInvite);
  const [preparedInvite, setPreparedInvite] = useState<Invitation | null>(null);
  const [csvRows, setCsvRows] = useState<EnrollmentCsvRow[]>([]);
  const [csvName, setCsvName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");

  async function load() {
    setData(await api<EnrollmentData>("enrollment"));
  }

  useEffect(() => {
    setOrigin(window.location.origin);
    load().catch((err) => setError(err instanceof Error ? err.message : "Unable to load enrollment."));
  }, []);

  const pendingInvitations = useMemo(
    () => data?.invitations.filter((item) => item.status === "PENDING") ?? [],
    [data],
  );

  async function createInvitation(event: FormEvent) {
    event.preventDefault();
    setBusy("invite");
    setError(null);
    setMessage(null);
    setPreparedInvite(null);
    try {
      const result = await api<Invitation & { delivery: Delivery }>("invitations", {
        method: "POST",
        body: JSON.stringify({ ...invite, manual: true }),
      });
      setInvite(emptyInvite);
      setPreparedInvite(result);
      setMessage("Personal invitation created. No email was sent.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create invitation.");
    } finally {
      setBusy(null);
    }
  }

  async function approveMember(member: PendingMember, approve: boolean) {
    setBusy(`member-${member.id}`);
    setError(null);
    try {
      await api(`members/${member.id}/approve`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      });
      setMessage(`${member.name} was ${approve ? "approved" : "rejected"}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update membership.");
    } finally {
      setBusy(null);
    }
  }

  async function invitationAction(invitation: Invitation, action: "resend" | "revoke") {
    if (action === "revoke" && !window.confirm(`Revoke the invitation for ${invitation.email}?`)) return;
    if (action === "resend" && !window.confirm("Renew this invitation? Any previously shared link will stop working.")) return;
    setBusy(`${action}-${invitation.id}`);
    setError(null);
    try {
      const result = await api<(Invitation & { delivery?: Delivery })>(`invitations/${invitation.id}/${action}`, {
        method: "POST",
        ...(action === "resend" ? { body: JSON.stringify({ manual: true }) } : {}),
      });
      if (action === "resend") setPreparedInvite(result);
      else setPreparedInvite((current) => current?.id === invitation.id ? null : current);
      setMessage(
        action === "resend"
          ? result.delivery?.message || "Invitation renewed."
          : `Invitation for ${invitation.email} was revoked.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : `Unable to ${action} invitation.`);
    } finally {
      setBusy(null);
    }
  }

  async function readCsv(file: File) {
    setError(null);
    try {
      const rows = parseEnrollmentCsv(await file.text());
      setCsvRows(rows);
      setCsvName(file.name);
      setMessage(`${rows.length} roster row${rows.length === 1 ? "" : "s"} ready to import.`);
    } catch (err) {
      setCsvRows([]);
      setCsvName("");
      setError(err instanceof Error ? err.message : "Unable to read CSV roster.");
    }
  }

  async function importRoster() {
    if (csvRows.length === 0) return;
    setBusy("csv");
    setError(null);
    try {
      const result = await api<{ count: number; delivery: Delivery }>("invitations/bulk", {
        method: "POST",
        body: JSON.stringify({ rows: csvRows, manual: true }),
      });
      setCsvRows([]);
      setCsvName("");
      setPreparedInvite(null);
      setMessage(`${result.count} invitations created. ${result.delivery.message}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to import roster.");
    } finally {
      setBusy(null);
    }
  }

  function downloadTemplate() {
    const blob = new Blob([enrollmentCsvTemplate], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "responder-roadmap-member-roster.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  if (!data) return <p className="text-navy-500">Loading member enrollment…</p>;
  const joinUrl = `${origin}/join?code=${encodeURIComponent(data.department.joinCode)}`;
  const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=10&data=${encodeURIComponent(joinUrl)}`;

  return (
    <div>
      <PageHeader
        kicker="Department access"
        title="Member Enrollment"
        description="Invite individual members, import a class roster, approve join requests, and keep every invitation accounted for."
        actions={
          <Button variant="secondary" onClick={() => void load()} disabled={busy !== null}>
            <RefreshCw size={17} /> Refresh
          </Button>
        }
      />
      <Flash message={error} tone="danger" />
      <div className="mb-4"><Flash message={message} tone="current" /></div>

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Card className="p-4"><div className="text-sm text-navy-500">Pending approvals</div><div className="display mt-1 text-3xl font-bold">{data.pendingMembers.length}</div></Card>
        <Card className="p-4"><div className="text-sm text-navy-500">Open invitations</div><div className="display mt-1 text-3xl font-bold">{pendingInvitations.length}</div></Card>
        <Card className="p-4"><div className="text-sm text-navy-500">Invitation delivery</div><div className="mt-2"><Badge>Copy and send yourself</Badge></div></Card>
      </div>

      <Card className="mb-6 p-5">
        <h2 className="display text-2xl font-bold">Share a department invite</h2>
        <p className="mt-1 text-sm text-navy-600">Copy a ready-to-send message and paste it into your own email or text. No recipient address is needed here. Members request to join, then a Training Officer approves them.</p>
        <div className="mt-3"><CopyInviteText label="Copy invite and code" text={origin ? departmentInviteText(origin, data.department.name, data.department.joinCode) : ""} /></div>
      </Card>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <div className="flex items-center gap-2"><UserPlus size={21} /><h2 className="display text-2xl font-bold">Create a personal invitation</h2></div>
          <p className="mt-1 text-sm text-navy-500">Use this for one recipient and a specific role. The address identifies who can accept the link. Nothing is sent automatically, and the link expires after 14 days.</p>
          <form onSubmit={createInvitation} className="mt-5 grid gap-4 md:grid-cols-2">
            <Field label="Email address" required><Input type="email" value={invite.email} onChange={(event) => setInvite({ ...invite, email: event.target.value })} required /></Field>
            <Field label="Department role"><Select value={invite.role} onChange={(event) => setInvite({ ...invite, role: event.target.value as Role })}>{Object.entries(ROLE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></Field>
            <Field label="Rank / position"><Input value={invite.rank} onChange={(event) => setInvite({ ...invite, rank: event.target.value })} placeholder="Firefighter, Lieutenant, Captain" /></Field>
            <Field label="Station"><Input value={invite.station} onChange={(event) => setInvite({ ...invite, station: event.target.value })} placeholder="Station 4" /></Field>
            <Field label="Shift"><Input value={invite.shift} onChange={(event) => setInvite({ ...invite, shift: event.target.value })} placeholder="A, B, or C" /></Field>
            <div className="flex items-end"><Button type="submit" className="w-full" disabled={busy !== null}>{busy === "invite" ? "Creating…" : "Create invitation to copy"}</Button></div>
          </form>
          {preparedInvite && origin ? <div className="mt-4 rounded-lg border border-navy-200 p-3">
            <p className="mb-2 break-all text-sm text-navy-600">Send this personal invitation only to {preparedInvite.email || "the intended recipient"}.</p>
            <CopyInviteText key={preparedInvite.token} label="Copy personal invitation" text={personalInviteText(origin, data.department.name, preparedInvite.token, preparedInvite.email)} />
          </div> : null}
        </Card>

        <Card className="p-5 text-center">
          <div className="flex items-center justify-center gap-2"><QrCode size={20} /><h2 className="display text-xl font-bold">Join-code QR</h2></div>
          {/* Join codes are rendered by a QR endpoint, so framework image optimization is not useful here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {origin ? <img src={qrUrl} alt={`QR code for department join code ${data.department.joinCode}`} className="mx-auto mt-3 h-[220px] w-[220px] rounded-md border border-navy-100" /> : null}
          <div className="display mt-3 text-2xl font-bold tracking-wider">{data.department.joinCode}</div>
          <p className="mt-1 text-xs text-navy-500">For new or existing ResponderRoadmap users. Every join-code request remains pending until a Training Officer approves it.</p>
          <div className="mt-4 space-y-2">
            <CopyInviteText label="Copy code only" text={data.department.joinCode} variant="secondary" />
            <CopyInviteText label="Copy join link" text={origin ? joinUrl : ""} variant="secondary" />
          </div>
        </Card>
      </div>

      <Card className="mt-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><div className="flex items-center gap-2"><Upload size={20} /><h2 className="display text-2xl font-bold">Import class or academy roster</h2></div><p className="mt-1 text-sm text-navy-500">Upload up to 250 members. Columns: email, role, rank, station, shift. Copy the individual messages from Invitation history.</p></div>
          <Button variant="secondary" onClick={downloadTemplate}><Download size={16} /> Download CSV template</Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800"><Upload size={16} /> Choose CSV<input type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => { const file = event.target.files?.[0]; if (file) void readCsv(file); event.target.value = ""; }} /></label>
          {csvName ? <span className="text-sm text-navy-600">{csvName} · {csvRows.length} rows</span> : <span className="text-sm text-navy-400">No roster selected</span>}
          <Button onClick={() => void importRoster()} disabled={csvRows.length === 0 || busy !== null}>{busy === "csv" ? "Importing…" : `Create ${csvRows.length || ""} invitations`}</Button>
        </div>
        {csvRows.length > 0 ? <div className="mt-4 table-wrap"><table className="table"><thead><tr><th>Email</th><th>Role</th><th>Rank</th><th>Station / Shift</th></tr></thead><tbody>{csvRows.slice(0, 10).map((row) => <tr key={row.email}><td>{row.email}</td><td>{ROLE_LABELS[row.role]}</td><td>{row.rank || "—"}</td><td>{row.station || "—"}{row.shift ? ` · ${row.shift}` : ""}</td></tr>)}</tbody></table>{csvRows.length > 10 ? <p className="p-3 text-xs text-navy-500">Showing 10 of {csvRows.length} rows.</p> : null}</div> : null}
      </Card>

      <Card className="mt-6">
        <div className="border-b border-navy-100 p-5"><h2 className="display text-2xl font-bold">Pending join-code approvals</h2><p className="text-sm text-navy-500">Approve only people you recognize as members of {data.department.name}.</p></div>
        {data.pendingMembers.length === 0 ? <p className="p-5 text-sm text-navy-500">No members are waiting for approval.</p> : <div className="divide-y divide-navy-100">{data.pendingMembers.map((member) => <div key={member.id} className="flex flex-wrap items-center justify-between gap-4 p-4"><div><div className="font-semibold">{member.name}</div><div className="text-sm text-navy-500">{member.email} · requested {dateLabel(member.joinedAt)}</div></div><div className="flex gap-2"><Button variant="danger" disabled={busy !== null} onClick={() => void approveMember(member, false)}><X size={16} /> Reject</Button><Button variant="success" disabled={busy !== null} onClick={() => void approveMember(member, true)}><Check size={16} /> Approve</Button></div></div>)}</div>}
      </Card>

      <Card className="mt-6">
        <div className="border-b border-navy-100 p-5"><h2 className="display text-2xl font-bold">Invitation history</h2><p className="text-sm text-navy-500">Copy, renew, or revoke outstanding access links.</p></div>
        {data.invitations.length === 0 ? <p className="p-5 text-sm text-navy-500">No invitations created yet.</p> : <div className="table-wrap"><table className="table"><thead><tr><th>Member</th><th>Role</th><th>Status</th><th>Expires</th><th>Actions</th></tr></thead><tbody>{data.invitations.map((item) => { const pending = item.status === "PENDING"; const expired = pending && new Date(item.expiresAt).getTime() < Date.now(); return <tr key={item.id}><td><div className="font-semibold">{item.email || "Open invitation"}</div><div className="text-xs text-navy-400">Created by {item.invitedByName}</div></td><td>{ROLE_LABELS[item.role] || item.role}</td><td><Badge tone={invitationTone(item.status, item.expiresAt)}>{expired ? "expired" : item.status.toLowerCase()}</Badge></td><td>{dateLabel(item.expiresAt)}</td><td><div className="flex flex-wrap gap-2">{pending && !expired && origin ? <CopyInviteText key={item.token} label="Copy personal invitation" text={personalInviteText(origin, data.department.name, item.token, item.email)} variant="secondary" disabled={busy !== null} /> : null}<Button variant="secondary" disabled={!pending || busy !== null} onClick={() => void invitationAction(item, "resend")}><RefreshCw size={15} /> Renew link</Button><Button variant="ghost" disabled={!pending || busy !== null} onClick={() => void invitationAction(item, "revoke")}>Revoke</Button></div></td></tr>; })}</tbody></table></div>}
      </Card>
    </div>
  );
}
