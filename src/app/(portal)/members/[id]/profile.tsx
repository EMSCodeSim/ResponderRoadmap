"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { activityText } from "@/lib/activity";
import { formatDate, relativeTime } from "@/lib/dates";
import { assignmentStatusLabel } from "@/lib/progress";
import {
  Badge,
  Button,
  Card,
  Field,
  Flash,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  Select,
  TextArea,
  assignmentTone,
  certTone,
} from "@/components/ui";
import { EVIDENCE_TYPE_LABELS, ROLE_LABELS, type Role } from "@/lib/constants";
import TranscriptPanel from "./transcript-panel";

type Member = {
  id: string;
  name: string;
  displayName: string | null;
  rank: string | null;
  station: string | null;
  shift: string | null;
  position: string | null;
  employeeNumber: string | null;
  status: string;
  role: Role;
  assignments: Array<{
    id: string;
    taskBookTitle: string;
    percent: number;
    status: string;
    dueDate: string | null;
    pendingApproval: number;
    overdue: number;
    complete: number;
    totalRequired: number;
  }>;
  credentialDetails: Array<{
    id: string;
    credentialName: string;
    label: string;
    health: string;
    expirationDate: string | null;
    issueDate: string | null;
    doesNotExpire: boolean;
    source: string;
    issuer: string;
    credentialNumber: string | null;
  }>;
  assignmentDetails: Array<{
    id: string;
    taskBookTitle: string;
    version: string;
    assignedDate: string;
    dueDate: string | null;
    assignedByName: string;
    evaluatorName: string | null;
    progress: { percent: number; status: string; complete: number; totalRequired: number; pendingApproval: number; overdue: number };
    sections: Array<{
      id: string;
      title: string;
      requirements: Array<{
        id: string;
        title: string;
        evidenceType: string;
        isRequired: boolean;
        completion: {
          id: string;
          status: string;
          memberNotes: string;
          evidence: Array<{ id: string; type: string; description: string }>;
          signOffs: Array<{ id: string; result: string; notes: string; signedAt: string; evaluatorName: string }>;
        } | null;
      }>;
    }>;
  }>;
  activity: Array<{ id: string; type: string; timestamp: string; metadata: Record<string, unknown>; actorName: string | null }>;
  evidence: Array<{ id: string; type: string; description: string; uploadedAt: string; requirementTitle: string; taskBookTitle: string }>;
  notes: Array<{ id: string; body: string; createdAt: string; authorName: string }>;
};

type CredentialDraft = {
  id?: string;
  credentialName: string;
  issuer: string;
  credentialNumber: string;
  issueDate: string;
  expirationDate: string;
  doesNotExpire: boolean;
};
const emptyCredential: CredentialDraft = {
  credentialName: "", issuer: "", credentialNumber: "", issueDate: "", expirationDate: "", doesNotExpire: false,
};

type MemberQualification = { id: string; name: string; category: string; status: string; requirementsMet: boolean; nextAction: { owner: string; action: string }; authorization: { restriction: string; reviewDate: string | null } | null };

const TABS = [
  ["overview", "Overview"],
  ["training-history", "Training History"],
  ["ce-breakdown", "CE Breakdown"],
  ["task-books", "Task Books"],
  ["assignments", "Assignments"],
  ["certifications", "Certifications"],
  ["qualifications", "Qualifications"],
  ["activity", "Activity"],
  ["evidence", "Evidence"],
  ["notes", "Notes"],
] as const;

export default function MemberProfile() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const tab = search.get("tab") || "overview";
  const [member, setMember] = useState<Member | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [books, setBooks] = useState<Array<{ id: string; title: string; status: string }>>([]);
  const [assignId, setAssignId] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [canEditDetails, setCanEditDetails] = useState(false);
  const [canManageRoles, setCanManageRoles] = useState(false);
  const [currentRole, setCurrentRole] = useState<Role | null>(null);
  const [qualifications, setQualifications] = useState<MemberQualification[]>([]);
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [credentialDraft, setCredentialDraft] = useState<CredentialDraft | null>(null);
  const [credentialError, setCredentialError] = useState<string | null>(null);
  const [savingCredential, setSavingCredential] = useState(false);
  const [details, setDetails] = useState({ displayName: "", rank: "", position: "", station: "", shift: "", employeeNumber: "" });

  async function load() {
    const data = await api<Member>(`members/${params.id}`);
    setMember(data);
    setDetails({ displayName: data.displayName || "", rank: data.rank || "", position: data.position || "", station: data.station || "", shift: data.shift || "", employeeNumber: data.employeeNumber || "" });
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
    api<Array<{ id: string; title: string; status: string }>>("task-books").then(setBooks).catch(() => undefined);
    api<{ role: Role }>("auth/me").then((session) => { setCurrentRole(session.role); setCanEditDetails(session.role === "TRAINING_OFFICER" || session.role === "DEPARTMENT_ADMINISTRATOR"); setCanManageRoles(session.role === "DEPARTMENT_ADMINISTRATOR"); }).catch(() => setCanEditDetails(false));
    api<{ roles: MemberQualification[] }>(`members/${params.id}/qualifications`).then((data) => setQualifications(data.roles)).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  const pending = useMemo(
    () =>
      member?.assignmentDetails.flatMap((assignment) =>
        assignment.sections.flatMap((section) =>
          section.requirements
            .filter((req) => req.completion?.status === "SUBMITTED")
            .map((req) => ({ assignment, req })),
        ),
      ) ?? [],
    [member],
  );
  const returnedCount = useMemo(
    () =>
      member?.assignmentDetails.reduce(
        (sum, assignment) =>
          sum +
          assignment.sections.reduce(
            (sectionSum, section) =>
              sectionSum + section.requirements.filter((req) => req.completion?.status === "RETURNED").length,
            0,
          ),
        0,
      ) ?? 0,
    [member],
  );

  async function saveNote(event: FormEvent) {
    event.preventDefault();
    try {
      await api(`members/${params.id}/notes`, { method: "POST", body: JSON.stringify({ body: note }) });
      setNote("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to save note.");
    }
  }

  async function assignBook() {
    if (!assignId) return;
    try {
      await api("assignments", { method: "POST", body: JSON.stringify({ templateId: assignId, membershipIds: [params.id] }) });
      setMessage("Task Book assigned.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to assign.");
    }
  }

  async function updateRole(role: Role) {
    await api(`members/${params.id}`, { method: "PATCH", body: JSON.stringify({ role }) });
    await load();
  }

  async function saveDetails(event: FormEvent) {
    event.preventDefault();
    setSavingDetails(true); setDetailsError(null); setMessage(null);
    try {
      await api(`members/${params.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          displayName: details.displayName.trim() || null,
          rank: details.rank.trim() || null,
          position: details.position.trim() || null,
          station: details.station.trim() || null,
          shift: details.shift.trim() || null,
          employeeNumber: details.employeeNumber.trim() || null,
        }),
      });
      await load();
      setMessage("Member details updated.");
    } catch (err) {
      setDetailsError(err instanceof ApiError ? err.message : "Unable to update member details.");
    } finally { setSavingDetails(false); }
  }

  function openCredential(item?: Member["credentialDetails"][number]) {
    setCredentialError(null);
    setMessage(null);
    setCredentialDraft(item ? {
      id: item.id, credentialName: item.credentialName, issuer: item.issuer,
      credentialNumber: item.credentialNumber || "", issueDate: item.issueDate?.slice(0, 10) || "",
      expirationDate: item.expirationDate?.slice(0, 10) || "", doesNotExpire: item.doesNotExpire,
    } : { ...emptyCredential });
  }

  async function saveCredential(event: FormEvent) {
    event.preventDefault();
    if (!credentialDraft || savingCredential) return;
    setCredentialError(null);
    setSavingCredential(true);
    try {
      await api("credentials", { method: "POST", body: JSON.stringify({
        ...credentialDraft, membershipId: params.id,
        issueDate: credentialDraft.issueDate || null,
        expirationDate: credentialDraft.doesNotExpire ? null : credentialDraft.expirationDate,
      }) });
      setCredentialDraft(null);
      setMessage(credentialDraft.id ? "Certification updated." : "Certification added.");
      try { await load(); } catch { setMessage("Certification saved. Refresh to see the updated list."); }
    } catch (err) {
      setCredentialError(err instanceof ApiError ? err.message : "Unable to save the certification.");
    } finally { setSavingCredential(false); }
  }

  if (error) return <p className="text-danger">{error}</p>;
  if (!member) return <p className="text-navy-500">Loading member…</p>;

  return (
    <div>
      <PageHeader
        kicker="Member profile"
        title={member.name}
        description={`${member.rank ?? "Unranked"} · ${member.station ?? "No station"} · ${member.shift ? `${member.shift} Shift` : "No shift"}`}
        actions={<Badge tone={member.status === "ACTIVE" ? "current" : "neutral"}>{member.status.toLowerCase()}</Badge>}
      />
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([id, label]) => (
          <Link
            key={id}
            href={`/members/${member.id}?tab=${id}`}
            className={`rounded-md px-3 py-2 text-sm font-semibold ${tab === id ? "bg-navy-900 text-white" : "bg-white text-navy-700 border border-navy-200"}`}
          >
            {label}
          </Link>
        ))}
      </div>
      <Flash message={message} tone="current" />

      {tab === "overview" && (
        <div className="grid gap-6 xl:grid-cols-3">
          {canEditDetails ? <Card className="p-5 xl:col-span-3">
            <div id="member-details" className="flex flex-wrap items-center justify-between gap-2 scroll-mt-20">
              <h2 className="display text-2xl font-bold">Member details</h2>
              <Link href={`/members/${member.id}?tab=certifications`} className="inline-flex min-h-11 items-center font-semibold text-fire underline">Manage certifications</Link>
            </div>
            <p className="mt-1 text-sm text-navy-500">Update this member’s department assignment and identification information.</p>
            <Flash message={detailsError} tone="danger" />
            <form onSubmit={saveDetails} className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Field label="Department display name">
                <Input value={details.displayName} maxLength={120} onChange={(event) => setDetails({ ...details, displayName: event.target.value })} placeholder={member.displayName ? undefined : member.name} />
                <span className="mt-1 block text-xs text-navy-500">Changes the name on this roster and profile, not the member’s account. Leave blank to use their account name.</span>
              </Field>
              <Field label="Rank"><Input value={details.rank} onChange={(event) => setDetails({ ...details, rank: event.target.value })} placeholder="Firefighter" /></Field>
              <Field label="Position"><Input value={details.position} onChange={(event) => setDetails({ ...details, position: event.target.value })} placeholder="Driver / Engineer" /></Field>
              <Field label="Station"><Input value={details.station} onChange={(event) => setDetails({ ...details, station: event.target.value })} placeholder="Station 1" /></Field>
              <Field label="Shift"><Input value={details.shift} onChange={(event) => setDetails({ ...details, shift: event.target.value })} placeholder="A" /></Field>
              <Field label="Employee number"><Input value={details.employeeNumber} onChange={(event) => setDetails({ ...details, employeeNumber: event.target.value })} placeholder="Optional" /></Field>
              <div className="sm:col-span-2 xl:col-span-3"><Button type="submit" disabled={savingDetails}>{savingDetails ? "Saving…" : "Save member details"}</Button></div>
            </form>
          </Card> : null}
          <Card className="p-5 xl:col-span-3">
            <h2 className="display text-2xl font-bold">Development status</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-md border border-navy-200 p-3"><div className="kicker">Approved</div><div className="display text-3xl font-bold">{member.assignments.reduce((sum, item) => sum + item.complete, 0)}</div></div>
              <div className="rounded-md border border-navy-200 p-3"><div className="kicker">Remaining</div><div className="display text-3xl font-bold">{member.assignments.reduce((sum, item) => sum + Math.max(0, item.totalRequired - item.complete), 0)}</div></div>
              <div className="rounded-md border border-navy-200 p-3"><div className="kicker">Awaiting Evaluation</div><div className="display text-3xl font-bold">{member.assignments.reduce((sum, item) => sum + item.pendingApproval, 0)}</div></div>
              <div className="rounded-md border border-navy-200 p-3"><div className="kicker">Returned</div><div className="display text-3xl font-bold">{returnedCount}</div></div>
            </div>
          </Card>
          <Card className="p-5 xl:col-span-2">
            <h2 className="display text-2xl font-bold">Active Task Books and Assignments</h2>
            {member.assignments.length === 0 ? (
              <p className="mt-3 text-sm text-navy-500">No department Task Books assigned.</p>
            ) : (
              <ul className="mt-3 divide-y divide-navy-100">
                {member.assignments.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="font-semibold">{item.taskBookTitle}</div>
                      <div className="text-xs text-navy-500">
                        {item.complete}/{item.totalRequired} complete
                        {item.pendingApproval ? ` · ${item.pendingApproval} pending approval` : ""}
                        {item.overdue ? ` · ${item.overdue} overdue` : ""}
                        {item.dueDate ? ` · due ${formatDate(item.dueDate)}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <ProgressBar value={item.percent} />
                      <Badge tone={assignmentTone(item.status)}>{assignmentStatusLabel(item.status)}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <h2 className="display text-2xl font-bold">Certification Snapshot</h2>
            <ul className="mt-3 space-y-2">
              {member.credentialDetails.map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-2 text-sm">
                  <span>{item.credentialName}</span>
                  <Badge tone={certTone(item.health)}>{item.label}</Badge>
                </li>
              ))}
              {member.credentialDetails.length === 0 ? <li className="text-sm text-navy-500">No department credentials on file.</li> : null}
            </ul>
          </Card>
          <Card className="p-5 xl:col-span-3">
            <h2 className="display text-2xl font-bold">Recent Activity</h2>
            <ul className="mt-3 divide-y divide-navy-100">
              {member.activity.slice(0, 8).map((event) => (
                <li key={event.id} className="flex justify-between gap-3 py-2 text-sm">
                  <span>{activityText(event.type, event.metadata, event.actorName)}</span>
                  <span className="text-navy-400">{relativeTime(event.timestamp)}</span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {tab === "task-books" && (
        <div className="space-y-4">
          {canEditDetails ? <Card className="flex flex-wrap items-end gap-3 p-4">
            <Field label="Assign a published Task Book">
              <Select value={assignId} onChange={(e) => setAssignId(e.target.value)}>
                <option value="">Select Task Book</option>
                {books
                  .filter((book) => book.status === "ACTIVE")
                  .map((book) => (
                    <option key={book.id} value={book.id}>
                      {book.title}
                    </option>
                  ))}
              </Select>
            </Field>
            <Button type="button" onClick={assignBook} disabled={!assignId}>
              Assign
            </Button>
          </Card> : null}
          {member.assignmentDetails.map((assignment) => (
            <Card key={assignment.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="display text-2xl font-bold">{assignment.taskBookTitle}</h2>
                  <p className="text-sm text-navy-500">
                    Version {assignment.version} · assigned {formatDate(assignment.assignedDate)} by {assignment.assignedByName}
                    {assignment.evaluatorName ? ` · evaluator ${assignment.evaluatorName}` : ""}
                  </p>
                </div>
                <Badge tone={assignmentTone(assignment.progress.status)}>{assignmentStatusLabel(assignment.progress.status)}</Badge>
              </div>
              <div className="mt-3">
                <ProgressBar value={assignment.progress.percent} />
              </div>
              {assignment.sections.map((section) => (
                <div key={section.id} className="mt-4">
                  <div className="kicker">{section.title}</div>
                  <ul className="mt-2 divide-y divide-navy-100">
                    {section.requirements.map((req) => (
                      <li key={req.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span>
                          {req.title}
                          {!req.isRequired ? <span className="text-navy-400"> (optional)</span> : null}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-navy-400">
                            {EVIDENCE_TYPE_LABELS[req.evidenceType as keyof typeof EVIDENCE_TYPE_LABELS]}
                          </span>
                          <Badge
                            tone={
                              req.completion?.status === "APPROVED"
                                ? "current"
                                : req.completion?.status === "SUBMITTED"
                                  ? "warn"
                                  : req.completion?.status === "RETURNED"
                                    ? "danger"
                                    : "neutral"
                            }
                          >
                            {req.completion?.status?.replaceAll("_", " ").toLowerCase() || "not started"}
                          </Badge>
                          {req.completion?.status === "SUBMITTED" && currentRole !== "COMPANY_OFFICER" ? (
                            <Link href="/assignments?tab=sign-off" className="text-xs font-semibold text-fire">
                              Review
                            </Link>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </Card>
          ))}
        </div>
      )}

      {tab === "training-history" ? <TranscriptPanel mode="history" /> : null}
      {tab === "ce-breakdown" ? <TranscriptPanel mode="ce" /> : null}
      {tab === "assignments" ? <div className="space-y-3">{member.assignmentDetails.length ? member.assignmentDetails.map((assignment) => <Card key={assignment.id} className="p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="display text-xl font-bold">{assignment.taskBookTitle}</h2><p className="text-sm text-navy-500">Version {assignment.version} · assigned {formatDate(assignment.assignedDate)}{assignment.dueDate ? ` · due ${formatDate(assignment.dueDate)}` : ""}</p></div><Badge tone={assignmentTone(assignment.progress.status)}>{assignmentStatusLabel(assignment.progress.status)}</Badge></div><div className="mt-3"><ProgressBar value={assignment.progress.percent} /></div><p className="mt-2 text-sm text-navy-600">{assignment.progress.complete} of {assignment.progress.totalRequired} required items approved{assignment.progress.pendingApproval ? ` · ${assignment.progress.pendingApproval} awaiting review` : ""}</p></Card>) : <Card className="p-5 text-sm text-navy-500">No department assignments are recorded.</Card>}</div> : null}

      {tab === "certifications" && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <h2 className="display text-xl font-bold">Department certifications</h2>
              <p className="text-sm text-navy-500">Records for {member.name}.</p>
            </div>
            {canEditDetails ? <Button onClick={() => openCredential()}>Add certification</Button> : null}
          </div>
          {!member.credentialDetails.length ? <p className="px-4 pb-4 text-sm text-navy-500">No certifications on file.</p> : null}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Credential</th>
                  <th>Issuer</th>
                  <th>Number</th>
                  <th>Expiration</th>
                  <th>Status</th>
                  {canEditDetails ? <th>Manage</th> : null}
                </tr>
              </thead>
              <tbody>
                {member.credentialDetails.map((item) => (
                  <tr key={item.id}>
                    <td className="font-semibold">{item.credentialName}</td>
                    <td>{item.issuer || "—"}</td>
                    <td>{item.credentialNumber || "—"}</td>
                    <td>{item.doesNotExpire ? "Does not expire" : formatDate(item.expirationDate)}</td>
                    <td>
                      <Badge tone={certTone(item.health)}>{item.label}</Badge>
                    </td>
                    {canEditDetails ? <td>{item.source === "APP_SHARED" ? <span className="text-xs text-navy-500">Shared by member</span> : <Button variant="secondary" onClick={() => openCredential(item)} aria-label={`Edit ${item.credentialName}`}>Edit</Button>}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "certifications" && canEditDetails && credentialDraft ? (
        <Modal open title={credentialDraft.id ? "Edit certification" : "Add certification"} onClose={() => { if (!savingCredential) setCredentialDraft(null); }}>
          <form onSubmit={saveCredential} className="grid gap-3">
            <p className="text-sm text-navy-600">Member: <strong>{member.name}</strong></p>
            <Flash message={credentialError} tone="danger" />
            <Field label="Certification name"><Input required maxLength={180} value={credentialDraft.credentialName} onChange={(e) => setCredentialDraft({ ...credentialDraft, credentialName: e.target.value })} placeholder="e.g. Fire Officer I" /></Field>
            <Field label="Issuer"><Input value={credentialDraft.issuer} onChange={(e) => setCredentialDraft({ ...credentialDraft, issuer: e.target.value })} /></Field>
            <Field label="Certification number"><Input value={credentialDraft.credentialNumber} onChange={(e) => setCredentialDraft({ ...credentialDraft, credentialNumber: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Issued on"><Input type="date" value={credentialDraft.issueDate} onChange={(e) => setCredentialDraft({ ...credentialDraft, issueDate: e.target.value })} /></Field>
              <Field label="Expires on"><Input type="date" required={!credentialDraft.doesNotExpire} disabled={credentialDraft.doesNotExpire} min={credentialDraft.issueDate || undefined} value={credentialDraft.expirationDate} onChange={(e) => setCredentialDraft({ ...credentialDraft, expirationDate: e.target.value })} /></Field>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={credentialDraft.doesNotExpire} onChange={(e) => setCredentialDraft({ ...credentialDraft, doesNotExpire: e.target.checked })} /> Does not expire</label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={savingCredential}>{savingCredential ? "Saving…" : "Save certification"}</Button>
              <Button type="button" variant="secondary" disabled={savingCredential} onClick={() => setCredentialDraft(null)}>Cancel</Button>
            </div>
          </form>
        </Modal>
      ) : null}

      {tab === "qualifications" ? <Card className="p-5"><h2 className="display text-xl font-bold">Department-authorized qualifications</h2>{qualifications.length ? <ul className="mt-3 divide-y divide-navy-100">{qualifications.map((item) => <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3"><div><strong>{item.name}</strong><div className="text-sm text-navy-500">{item.category} · {item.nextAction.action}{item.nextAction.owner !== "None" ? ` · ${item.nextAction.owner}` : ""}</div>{item.authorization?.restriction ? <p className="mt-1 text-sm">Restriction: {item.authorization.restriction}</p> : null}</div><Badge tone={item.status === "APPROVED" ? "current" : item.status === "RENEWAL_REQUIRED" ? "warn" : "neutral"}>{item.status.replaceAll("_", " ")}</Badge></li>)}</ul> : <p className="mt-3 text-sm text-navy-500">No department qualification requirements are configured for this member.</p>}</Card> : null}

      {tab === "activity" && (
        <Card className="p-5">
          <ul className="divide-y divide-navy-100">
            {member.activity.map((event) => (
              <li key={event.id} className="py-3">
                <div className="font-medium">{activityText(event.type, event.metadata, event.actorName)}</div>
                <div className="text-xs text-navy-400">{relativeTime(event.timestamp)}</div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {tab === "evidence" && (
        <Card className="p-5">
          {member.evidence.length === 0 ? (
            <p className="text-sm text-navy-500">No department evidence submitted yet.</p>
          ) : (
            <ul className="space-y-3">
              {member.evidence.map((item) => (
                <li key={item.id} className="rounded-md border border-navy-200 p-3">
                  <div className="font-semibold">{item.requirementTitle}</div>
                  <div className="text-xs text-navy-500">
                    {item.taskBookTitle} · {item.type} · {formatDate(item.uploadedAt)}
                  </div>
                  <p className="mt-2 text-sm">{item.description}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {tab === "notes" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Card className="p-5 xl:col-span-2">
            <h2 className="display text-2xl font-bold">Department notes</h2>
            <p className="text-xs text-navy-500">These notes stay with the department. They are not part of the member&apos;s personal Career Road.</p>
            <ul className="mt-3 space-y-3">
              {member.notes.map((item) => (
                <li key={item.id} className="rounded-md bg-navy-50 p-3 text-sm">
                  <div className="text-xs text-navy-400">
                    {item.authorName} · {relativeTime(item.createdAt)}
                  </div>
                  <p className="mt-1">{item.body}</p>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <form onSubmit={saveNote} className="space-y-3">
              <Field label="Add a training note">
                <TextArea value={note} onChange={(e) => setNote(e.target.value)} required />
              </Field>
              <Button type="submit">Save note</Button>
            </form>
            {canManageRoles ? <div className="mt-6">
              <Field label="Department role">
                <Select value={member.role} onChange={(e) => updateRole(e.target.value as Role)}>
                  {Object.entries(ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
            </div> : null}
          </Card>
        </div>
      )}

      {pending.length > 0 && tab === "overview" ? (
        <Card className="mt-6 p-5">
          <h2 className="display text-2xl font-bold">Awaiting evaluator review</h2>
          <ul className="mt-2 text-sm">
            {pending.map((item) => (
              <li key={item.req.id}>
                <Link className="font-semibold text-fire" href="/assignments?tab=sign-off">
                  {item.req.title}
                </Link>{" "}
                · {item.assignment.taskBookTitle}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
