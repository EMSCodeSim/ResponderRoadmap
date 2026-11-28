"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Select, certTone } from "@/components/ui";

type Credential = { id: string; credentialName: string; issuer: string; credentialNumber: string | null; expirationDate: string | null; doesNotExpire: boolean; verificationStatus: string; health: string };
type CredentialType = { id: string; name: string; issuerDefault: string | null };
type DepartmentAdminOverview = {
  pendingApprovals: number;
  openInvitations: number;
  credentialReviews: number;
  missingExpirationDates: number;
  expiringCredentials: number;
  approvalItems: Array<{ id: string; title: string; detail: string; href: string; kind: "member" | "credential" | "credential-date" | "evaluation" }>;
  setupChecks: Array<{ label: string; detail: string; href: string; done: boolean }>;
};
type AdminDepartment = { name: string; timezone: string; agencyType: string };
type AdminMember = { status: string };
type AdminEnrollment = {
  invitations: Array<{ status: string }>;
  pendingMembers: Array<{ id: string; name: string; email: string; joinedAt: string }>;
};
type AdminCredential = { id: string; memberId: string; memberName: string; credentialName: string; expirationDate: string | null; doesNotExpire: boolean; verificationStatus: string; health: string };
type AdminDashboard = { today?: { signOffs: Array<{ id: string; memberName: string; requirementTitle: string; taskBookTitle: string; href: string }>; signOffTotal: number } };
type AdminExpectation = { active: boolean };
type AdminTaskBook = { status: string };
type AdminTrainingSheetTemplate = { archived: boolean };
const emptyCertification = { credentialTypeId: "", credentialName: "", issuer: "", credentialNumber: "", issueDate: "", expirationDate: "", doesNotExpire: false };

export default function SettingsPage() {
  const [me, setMe] = useState<{ name: string; email: string; phone: string | null } | null>(null);
  const [nav, setNav] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [types, setTypes] = useState<CredentialType[]>([]);
  const [certification, setCertification] = useState(emptyCertification);
  const [savingCertification, setSavingCertification] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adminOverview, setAdminOverview] = useState<DepartmentAdminOverview | null>(null);
  const [adminOverviewError, setAdminOverviewError] = useState<string | null>(null);
  const [showPersonalAccount, setShowPersonalAccount] = useState(false);

  async function loadProfile() {
    const [session, account, certificationData] = await Promise.all([
      api<{ nav: string[] }>("auth/me"),
      api<{ name: string; email: string; phone: string | null }>("account"),
      api<{ credentials: Credential[]; types: CredentialType[] }>("my-credentials"),
    ]);
    setNav(session.nav); setMe(account); setName(account.name); setPhone(account.phone || "");
    setCredentials(certificationData.credentials); setTypes(certificationData.types);
  }

  useEffect(() => { void loadProfile().catch((err) => setError(err instanceof Error ? err.message : "Unable to load profile.")); }, []);

  useEffect(() => {
    if (!nav.includes("department")) return;
    let cancelled = false;
    async function loadAdminOverview() {
      setAdminOverviewError(null);
      try {
        const [department, roster, enrollment, departmentCredentials, expectations, taskBooks, sheetTemplates, dashboard] = await Promise.all([
          api<AdminDepartment>("department"),
          api<{ members: AdminMember[] }>("members"),
          api<AdminEnrollment>("enrollment"),
          api<{ credentials: AdminCredential[] }>("credentials"),
          api<{ profiles: AdminExpectation[] }>("training-expectations"),
          api<AdminTaskBook[]>("task-books"),
          api<AdminTrainingSheetTemplate[]>("training-sheet-templates"),
          api<AdminDashboard>("dashboard"),
        ]);
        const activeMembers = roster.members.filter((member) => member.status === "ACTIVE").length;
        const activeExpectations = expectations.profiles.filter((profile) => profile.active).length;
        const publishedTaskBooks = taskBooks.filter((book) => book.status === "ACTIVE").length;
        const availableSheetTemplates = sheetTemplates.filter((template) => !template.archived).length;
        const approvalItems: DepartmentAdminOverview["approvalItems"] = [
          ...enrollment.pendingMembers.map((member) => ({
            id: `member-${member.id}`,
            title: `${member.name} requested department access`,
            detail: `${member.email} · requested ${new Date(member.joinedAt).toLocaleDateString()}`,
            href: "/enrollment",
            kind: "member" as const,
          })),
          ...departmentCredentials.credentials.filter((credential) => credential.verificationStatus === "PENDING").map((credential) => ({
            id: `credential-${credential.id}`,
            title: `${credential.credentialName} needs verification`,
            detail: `Submitted by ${credential.memberName}`,
            href: `/members/${credential.memberId}?tab=certifications`,
            kind: "credential" as const,
          })),
          ...departmentCredentials.credentials.filter((credential) => !credential.doesNotExpire && !credential.expirationDate).map((credential) => ({
            id: `credential-date-${credential.id}`,
            title: `${credential.credentialName} needs an expiration date`,
            detail: `${credential.memberName} · add a date or explicitly mark Does not expire`,
            href: `/members/${credential.memberId}?tab=certifications`,
            kind: "credential-date" as const,
          })),
          ...(dashboard.today?.signOffs || []).map((signOff) => ({
            id: `evaluation-${signOff.id}`,
            title: `${signOff.requirementTitle} needs sign-off`,
            detail: `${signOff.memberName} · ${signOff.taskBookTitle}`,
            href: signOff.href,
            kind: "evaluation" as const,
          })),
          ...((dashboard.today?.signOffTotal || 0) > (dashboard.today?.signOffs.length || 0) ? [{
            id: "evaluation-more",
            title: `${dashboard.today!.signOffTotal - dashboard.today!.signOffs.length} more skill sign-off${dashboard.today!.signOffTotal - dashboard.today!.signOffs.length === 1 ? "" : "s"} need review`,
            detail: "Open the evaluation queue to review the remaining submissions.",
            href: "/evaluate",
            kind: "evaluation" as const,
          }] : []),
        ];
        const overview: DepartmentAdminOverview = {
          pendingApprovals: enrollment.pendingMembers.length,
          openInvitations: enrollment.invitations.filter((invitation) => invitation.status === "PENDING").length,
          credentialReviews: departmentCredentials.credentials.filter((credential) => credential.verificationStatus === "PENDING").length,
          missingExpirationDates: departmentCredentials.credentials.filter((credential) => !credential.doesNotExpire && !credential.expirationDate).length,
          expiringCredentials: departmentCredentials.credentials.filter((credential) => credential.health === "expiring").length,
          approvalItems,
          setupChecks: [
            {
              label: "Department profile",
              detail: department.name?.trim() && department.timezone?.trim() && department.agencyType ? "Department details and timezone are set." : "Add department name, agency type, and timezone.",
              href: "/department",
              done: Boolean(department.name?.trim() && department.timezone?.trim() && department.agencyType),
            },
            {
              label: "Member roster",
              detail: activeMembers ? `${activeMembers} active ${activeMembers === 1 ? "member" : "members"}` : "Add or invite department members.",
              href: "/enrollment",
              done: activeMembers > 0,
            },
            {
              label: "Training expectations",
              detail: activeExpectations ? `${activeExpectations} active ${activeExpectations === 1 ? "profile" : "profiles"}` : "Set expectations for at least one rank or position.",
              href: "/training-expectations",
              done: activeExpectations > 0,
            },
            {
              label: "Task Book library",
              detail: publishedTaskBooks ? `${publishedTaskBooks} published ${publishedTaskBooks === 1 ? "Task Book" : "Task Books"}` : "Publish a Task Book for your department.",
              href: "/task-books",
              done: publishedTaskBooks > 0,
            },
            {
              label: "Training Sheet templates",
              detail: availableSheetTemplates ? `${availableSheetTemplates} available ${availableSheetTemplates === 1 ? "template" : "templates"}` : "Create a reusable Training Sheet template.",
              href: "/training-sheet-templates",
              done: availableSheetTemplates > 0,
            },
          ],
        };
        if (!cancelled) setAdminOverview(overview);
      } catch (err) {
        if (!cancelled) setAdminOverviewError(err instanceof Error ? err.message : "Unable to load department status.");
      }
    }
    void loadAdminOverview();
    return () => { cancelled = true; };
  }, [nav]);

  async function save(event: FormEvent) {
    event.preventDefault(); setError(null);
    try {
      await api("account", { method: "PATCH", body: JSON.stringify({ name, phone, currentPassword: currentPassword || undefined, newPassword: newPassword || undefined }) });
      setMessage("Profile updated."); setCurrentPassword(""); setNewPassword("");
    } catch (err) { setError(err instanceof ApiError ? err.message : "Unable to update profile."); }
  }

  async function addCertification(event: FormEvent) {
    event.preventDefault(); setError(null); setSavingCertification(true);
    try {
      await api("my-credentials", { method: "POST", body: JSON.stringify(certification) });
      setCertification(emptyCertification); await loadProfile();
      setMessage("Certification added and shared with your department for review.");
    } catch (err) { setError(err instanceof ApiError ? err.message : "Unable to add certification."); }
    finally { setSavingCertification(false); }
  }

  const toolGroups = [
    { title: "Department settings", icon: "🏢", description: "Agency details and department defaults", items: [{ key: "department", href: "/department", title: "Department profile" }] },
    { title: "People & access", icon: "👥", description: "Enrollment, roles and evaluators", items: [{ key: "enrollment", href: "/enrollment", title: "Enrollment & invitations" }, { key: "members", href: "/members", title: "Roles & access" }, { key: "members", href: "/evaluators", title: "Evaluators" }] },
    { title: "Training configuration", icon: "⚙", description: "CE categories, grading and skill checklists", items: [{ key: "classes", href: "/training-sheet-templates/components", title: "Reusable training components" }] },
    { title: "Templates & libraries", icon: "📚", description: "Reusable task books, assignments and classes", items: [{ key: "task-books", href: "/task-books", title: "Task Book setup" }, { key: "assignments", href: "/assignment-library", title: "Assignment templates" }, { key: "classes", href: "/training-sheet-templates", title: "Training Sheet templates" }] },
    { title: "Training requirements", icon: "☑", description: "Annual hours and qualification expectations", items: [{ key: "department", href: "/training-expectations", title: "Training expectations" }] },
    { title: "Records management", icon: "📁", description: "Credential review, cleanup and recovery", items: [{ key: "certifications", href: "/certifications", title: "Credential review" }, { key: "task-books", href: "/training-cleanup", title: "Manage & remove content" }] },
    { title: "Reports & exports", icon: "📊", description: "Department reporting and exports", items: [{ key: "reports", href: "/reports", title: "Reports & exports" }] },
    { title: "Audit & security", icon: "🛡", description: "Department activity and access oversight", items: [{ key: "department", href: "/audit-history", title: "Audit history" }] },
  ].map((group) => ({ ...group, items: group.items.filter((item) => nav.includes(item.key)) })).filter((group) => group.items.length > 0);
  const hasAdminTools = toolGroups.length > 0;
  const setupReadyCount = adminOverview?.setupChecks.filter((check) => check.done).length ?? 0;
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const activeGroup = toolGroups.find((group) => group.title === selectedGroup);

  return <div>
    <PageHeader
      kicker={hasAdminTools ? "Department administration" : "My account"}
      title={hasAdminTools ? "Admin" : "My Profile"}
      description={hasAdminTools ? "Configure and maintain your department workspace. Daily work queues remain on Home and their respective tabs." : "Manage your contact information and certifications."}
      actions={hasAdminTools ? <Button type="button" variant="secondary" onClick={() => setShowPersonalAccount((value) => !value)}>{showPersonalAccount ? "Hide personal account" : "Personal account"}</Button> : undefined}
    />
    <Flash message={error} tone="danger" /><div className="mb-4"><Flash message={message} tone="current" /></div>
    {hasAdminTools ? (
      <div className="mb-6 space-y-6">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {toolGroups.map((group) => (
            <button key={group.title} type="button" aria-expanded={selectedGroup === group.title} aria-controls="admin-section" onClick={() => setSelectedGroup(selectedGroup === group.title ? null : group.title)} className="min-h-36 rounded-lg border border-navy-200 bg-white p-4 text-left hover:border-fire focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
              <span aria-hidden="true" className="block text-2xl">{group.icon}</span>
              <span className="mt-2 block font-bold text-navy-950">{group.title}</span>
              <span className="mt-1 block text-sm text-navy-500">{group.description}</span>
            </button>
          ))}
        </div>
        <div id="admin-section">
          {activeGroup ? <Card className="p-5">
            <h2 className="display text-xl font-bold">{activeGroup.title}</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {activeGroup.items.map((item) => <Link key={item.href} href={item.href} className="rounded-md border border-navy-200 p-4 font-semibold hover:border-fire">{item.title} →</Link>)}
            </div>
          </Card> : null}
        </div>
        {nav.includes("department") ? <details className="rounded-lg border border-navy-200 bg-white p-5">
          <summary className="cursor-pointer font-semibold">Department setup {adminOverview ? `· ${setupReadyCount} of ${adminOverview.setupChecks.length} ready` : ""}</summary>
          {adminOverviewError ? <p className="mt-3 text-sm text-danger">{adminOverviewError}</p> : null}
          {!adminOverview && !adminOverviewError ? <p className="mt-3 text-sm">Loading setup status…</p> : null}
          {adminOverview ? <ul className="mt-4 grid gap-3 sm:grid-cols-2">{adminOverview.setupChecks.map((check) => <li key={check.label}><Link href={check.href} className="flex justify-between gap-3 rounded-md border border-navy-200 p-3"><span><strong className="block">{check.label}</strong><span className="text-sm text-navy-500">{check.detail}</span></span><Badge tone={check.done ? "current" : "warn"}>{check.done ? "Ready" : "Needs setup"}</Badge></Link></li>)}</ul> : null}
        </details> : null}
      </div>
    ) : null}
    {(!hasAdminTools || showPersonalAccount) ? <section id="profile" className="scroll-mt-4 rounded-lg border border-navy-200 bg-navy-50/50 p-5">
      <h2 className="display mb-4 text-2xl font-bold text-navy-950">My profile</h2>
      <div className="grid gap-6 xl:grid-cols-2">
      <Card className="p-5"><h2 className="display text-2xl font-bold">Contact information</h2><form onSubmit={save} className="mt-4 space-y-3"><Field label="Name" required><Input value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Email"><Input value={me?.email ?? ""} disabled /></Field><Field label="Phone"><Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-0123" /></Field><Field label="Current password"><Input type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} /></Field><Field label="New password"><Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} /></Field><Button type="submit">Save profile</Button></form></Card>
      <Card className="p-5"><h2 className="display text-2xl font-bold">Add a certification</h2><p className="mt-1 text-sm text-navy-500">Your Training Officer can review member-entered certifications in the department certification report.</p><form onSubmit={addCertification} className="mt-4 space-y-3"><Field label="Certification" required><Select value={certification.credentialTypeId} onChange={(e) => { const type = types.find((item) => item.id === e.target.value); setCertification((value) => ({ ...value, credentialTypeId: e.target.value, credentialName: type?.name || value.credentialName, issuer: type?.issuerDefault || value.issuer })); }}><option value="">Enter a certification</option>{types.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}</Select></Field><Field label="Certification name" required><Input value={certification.credentialName} onChange={(e) => setCertification((value) => ({ ...value, credentialName: e.target.value }))} placeholder="EMT, Paramedic, Firefighter I…" /></Field><Field label="Issuing organization"><Input value={certification.issuer} onChange={(e) => setCertification((value) => ({ ...value, issuer: e.target.value }))} /></Field><Field label="Certification number"><Input value={certification.credentialNumber} onChange={(e) => setCertification((value) => ({ ...value, credentialNumber: e.target.value }))} /></Field><div className="grid gap-3 sm:grid-cols-2"><Field label="Issue date"><Input type="date" value={certification.issueDate} onChange={(e) => setCertification((value) => ({ ...value, issueDate: e.target.value }))} /></Field><Field label="Expiration date" required={!certification.doesNotExpire}><Input type="date" disabled={certification.doesNotExpire} value={certification.expirationDate} onChange={(e) => setCertification((value) => ({ ...value, expirationDate: e.target.value }))} /></Field></div><label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-navy-800"><input type="checkbox" checked={certification.doesNotExpire} onChange={(e) => setCertification((value) => ({ ...value, doesNotExpire: e.target.checked, expirationDate: e.target.checked ? "" : value.expirationDate }))} />This certification does not expire</label><Button type="submit" disabled={savingCertification}>{savingCertification ? "Adding…" : "Add certification"}</Button></form></Card>
      </div>
      <Card className="mt-6 p-5"><h2 className="display text-2xl font-bold">My certifications</h2>{credentials.length ? <div className="mt-4 divide-y divide-navy-100">{credentials.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><div className="font-semibold text-navy-900">{item.credentialName}</div><div className="text-sm text-navy-500">{item.issuer || "Issuer not entered"}{item.credentialNumber ? ` · ${item.credentialNumber}` : ""}</div></div><div className="text-right"><Badge tone={certTone(item.health)}>{item.doesNotExpire ? "Does not expire" : item.expirationDate ? `Expires ${new Date(item.expirationDate).toLocaleDateString()}` : "Expiration missing"}</Badge><div className="mt-1 text-xs text-navy-500">{item.verificationStatus === "PENDING" ? "Pending department review" : item.verificationStatus.toLowerCase().replaceAll("_", " ")}</div></div></div>)}</div> : <p className="mt-3 text-sm text-navy-500">No certifications have been added yet.</p>}</Card>
    </section> : null}
  </div>;
}
