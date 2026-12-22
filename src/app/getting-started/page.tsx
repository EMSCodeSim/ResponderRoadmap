"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { CopyInviteText } from "@/components/CopyInviteText";
import { departmentInviteText, personalInviteText } from "@/lib/member-invite-copy";
import { api, ApiError } from "@/lib/api";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import type { Role } from "@/lib/constants";
import { TASK_BOOK_IMPORT_HREF } from "@/lib/taskbook-fast-start";

type SetupDashboard = {
  personal?: boolean;
  summary: { activeMembers: number; activeTaskBooks: number; membersAssigned?: number };
};
type Department = { name: string; joinCode: string; plan?: string; agencyType?: string; operationalCapabilitiesJson?: string };
type Invitation = { id: string; email: string | null; role: Role; status: string; expiresAt: string };
type Enrollment = { invitations: Invitation[]; pendingMembers: Array<{ id: string }> };
type InviteResult = { token: string; email: string | null };

export default function GettingStartedPage() {
  const [onboarding, setOnboarding] = useState<{ answer: string; links: Array<{label: string; href: string}> } | null>(null);
  const [dashboard, setDashboard] = useState<SetupDashboard | null>(null);
  const [department, setDepartment] = useState<Department | null>(null);
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [preparedInvite, setPreparedInvite] = useState<InviteResult | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("MEMBER");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [nextDashboard, nextDepartment] = await Promise.all([
        api<SetupDashboard>("dashboard"),
        api<Department>("department"),
      ]);
      setDashboard(nextDashboard);
      setDepartment(nextDepartment);
      // Enrollment details are supplementary: users without enrollment access can still set up their department.
      try { setEnrollment(await api<Enrollment>("enrollment")); } catch { setEnrollment(null); }
      try { setOnboarding(await api<{ answer: string; links: Array<{label: string; href: string}> }>("ai/ask", { method: "POST", body: JSON.stringify({ question: "Show my onboarding progress", page: "/getting-started" }) })); } catch { setOnboarding(null); }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load department setup.");
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function inviteMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    setPreparedInvite(null);
    try {
      const result = await api<InviteResult>("invitations", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), role, manual: true }),
      });
      setMessage("Personal invitation created. No email was sent.");
      setPreparedInvite(result);
      setEmail("");
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to invite member.");
    } finally {
      setBusy(false);
    }
  }

  if (!dashboard || !department) {
    return <main className="mx-auto max-w-4xl p-6 text-navy-700" role="status">{error || "Loading department setup…"}</main>;
  }
  if (dashboard.personal) {
    return <main className="mx-auto max-w-4xl p-6"><p>This setup is for department administrators.</p><Link className="text-fire underline" href="/dashboard">Go to your dashboard</Link></main>;
  }

  const pendingInvitations = enrollment?.invitations.filter(item => item.status === "PENDING" && new Date(item.expiresAt).getTime() > Date.now()) ?? [];
  const pendingApprovals = enrollment?.pendingMembers.length ?? 0;
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 md:px-8">
      <header className="rounded-2xl bg-navy-950 p-6 text-white shadow-lg md:p-8">
        <p className="text-xs font-bold uppercase tracking-[.16em] text-white/60">Department setup</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight md:text-4xl">Let’s get {department.name} started</h1>
        <p className="mt-3 max-w-2xl text-white/75">Follow five practical milestones to complete your first department training session.</p>
      </header>

      {error ? <p role="alert" className="rounded-lg bg-danger-soft p-4 text-danger">{error}</p> : null}
      <Card className="border-2 border-fire p-6 md:p-8">
        <h2 className="text-2xl font-bold text-navy-900">Your five onboarding milestones</h2>
        {onboarding ? <><p className="mt-3 whitespace-pre-line text-sm leading-7 text-navy-700">{onboarding.answer}</p><div className="mt-4 flex flex-wrap gap-3">{onboarding.links.filter(link => link.href !== "/getting-started").map(link => <Link key={link.href} href={link.href} className="font-semibold text-fire underline">{link.label}</Link>)}</div></> : <p className="mt-3 text-sm text-navy-600">Live onboarding progress is unavailable. Use the existing department workflows below.</p>}
        <Button type="button" onClick={() => void refresh()}>Refresh progress</Button>
      </Card>
      <Card className="p-5 sm:p-6">
        <h2 className="text-xl font-bold text-navy-900">Bring your existing Task Book</h2>
        <p className="mt-2 text-sm text-navy-600">Already have a department Task Book on paper or in a file? Upload a PDF, Word (.docx), Excel (.xlsx), CSV, text, or Markdown file up to 4 MB to create an editable AI-assisted draft.</p>
        <ol className="mt-4 list-decimal space-y-1 pl-5 text-sm text-navy-700">
          <li>Choose your existing file.</li>
          <li>Compare the draft with the original and correct requirements and approval rules.</li>
          <li>Publish and assign only after training officer review.</li>
        </ol>
        <p className="mt-3 text-xs text-navy-600">Use an unsigned template with personal and confidential information removed. AI conversion requires configuration; no record is automatically published or assigned.</p>
        <Link href={TASK_BOOK_IMPORT_HREF} className="mt-4 inline-flex min-h-11 items-center rounded-md bg-fire px-4 py-2 text-sm font-semibold text-white hover:bg-fire-dark">Import an existing Task Book</Link>
      </Card>
      {<details className="rounded-xl border border-navy-200 bg-white p-5">
        <summary className="min-h-11 cursor-pointer content-center font-semibold text-navy-800">More setup options and other ways to start</summary>
        <div className="mt-5 space-y-6">
          <div id="first-action" className="flex flex-wrap gap-3 border-t border-navy-200 pt-5">
            <Link href="/task-books/fast-start" className="inline-flex min-h-11 items-center rounded-lg border border-navy-200 px-4 py-2 text-sm font-semibold text-navy-800">Create a Task Book</Link>
            <Link href="/assignments?assign=1" className="inline-flex min-h-11 items-center rounded-lg border border-navy-200 px-4 py-2 text-sm font-semibold text-navy-800">Create an Assignment</Link>
            <Link href="/classes" className="inline-flex min-h-11 items-center rounded-lg border border-navy-200 px-4 py-2 text-sm font-semibold text-navy-800">Create a Class / QR roster</Link>
          </div>
        </div>
      </details>}

      {<details className="rounded-xl border border-navy-200 bg-white p-5">
        <summary className="min-h-11 cursor-pointer content-center font-semibold text-navy-800">Invite members and manage enrollment</summary>
        <Card className="mt-5 p-6" >
        <div id="invite-member"><h2 className="text-2xl font-bold text-navy-900">Invite your first team member</h2><p className="mt-2 text-sm text-navy-600">Copy a department invitation and paste it into your own email. Join requests still require approval. For a specific role, create a personal invitation below.</p></div>
        {enrollment && origin && department.joinCode ? <div className="mt-3"><CopyInviteText label="Copy invite and code" text={departmentInviteText(origin, department.name, department.joinCode)} /></div> : null}
        <form className="mt-5 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end" onSubmit={inviteMember}>
          <Field label="Work email"><Input type="email" value={email} onChange={event => setEmail(event.target.value)} required placeholder="member@department.gov" /></Field>
          <Field label="Department role"><Select value={role} onChange={event => setRole(event.target.value as Role)}><option value="MEMBER">Member</option><option value="INSTRUCTOR">Instructor</option><option value="EVALUATOR">Captain / Evaluator</option><option value="TRAINING_OFFICER">Training Officer</option><option value="DEPARTMENT_ADMINISTRATOR">Administrator</option></Select></Field>
          <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create personal invitation to copy"}</Button>
        </form>
        {message ? <p role="status" className="mt-3 text-sm text-navy-700">{message}</p> : null}
        {preparedInvite && origin ? <div className="mt-2"><CopyInviteText key={preparedInvite.token} label="Copy personal invitation" text={personalInviteText(origin, department.name, preparedInvite.token, preparedInvite.email)} /></div> : null}
        {enrollment ? <div className="mt-6 rounded-lg border border-navy-200 bg-navy-50 p-4"><div className="flex flex-wrap justify-between gap-2"><h3 className="font-bold text-navy-900">Enrollment status</h3><Link href="/enrollment" className="text-sm font-semibold text-fire underline">Manage invitations and approvals</Link></div><p className="mt-2 text-sm text-navy-600">{pendingInvitations.length} pending invitation{pendingInvitations.length === 1 ? "" : "s"} · {pendingApprovals} join request{pendingApprovals === 1 ? "" : "s"} awaiting approval</p>{pendingInvitations.length ? <ul className="mt-3 space-y-2">{pendingInvitations.slice(0, 5).map(item => <li key={item.id} className="flex flex-wrap justify-between gap-2 text-sm text-navy-700"><span className="break-all">{item.email || "Invitation link"}</span><span className="text-amber-800">Awaiting acceptance</span></li>)}</ul> : null}</div> : null}
        <div className="mt-5 flex flex-wrap gap-4 text-sm"><Link href="/members" className="font-semibold text-fire underline">People and evaluator management</Link><Link href="/enrollment" className="font-semibold text-fire underline">Join codes and CSV import</Link></div>
        </Card>
      </details>}
      <div className="flex flex-wrap justify-between gap-4 border-t border-navy-200 pt-5 text-sm"><Link href="/dashboard" className="font-semibold text-navy-700 underline">Skip setup and open dashboard</Link><Link href="/getting-started" className="font-semibold text-fire underline" onClick={() => void refresh()}>Refresh checklist</Link></div>
    </main>
  );
}
