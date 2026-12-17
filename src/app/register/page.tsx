"use client";

import { FormEvent, Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { BrandMark } from "@/components/brand";
import { Button, Field, Flash, Input, Select } from "@/components/ui";
import { FREE_ACTIVE_MEMBER_LIMIT, isOpenAccountCreationAvailable } from "@/lib/account-access";

// Display-only rates for new departments. Upgrades are handled by email.
const registrationRates = [
  ["Crew", `1–${FREE_ACTIVE_MEMBER_LIMIT}`, "Free"],
  ["Station", "6–25", "$299"],
  ["Department", "26–50", "$499"],
  ["Department Plus", "51–100", "$799"],
  ["Division", "101–200", "$1,299"],
] as const;

function DepartmentRates() {
  return (
    <aside id="department-pricing" aria-labelledby="rates-heading" className="card w-full max-w-md scroll-mt-5 p-5 sm:p-6">
      <div className="kicker">Larger accounts</div>
      <h2 id="rates-heading" className="display mt-1 text-2xl font-bold">Annual department pricing</h2>
      <p className="mt-2 text-sm text-navy-600">One annual price covers your entire department within the active member range shown.</p>
      <table className="mt-5 w-full text-left text-sm tabular-nums">
        <caption className="sr-only">Annual rates in US dollars by active member count</caption>
        <thead className="text-xs text-navy-600">
          <tr>
            <th scope="col" className="pb-3">Plan</th>
            <th scope="col" className="px-2 pb-3 text-center">Active members</th>
            <th scope="col" className="pb-3 text-right">Per year</th>
          </tr>
        </thead>
        <tbody>
          {registrationRates.map(([plan, range, price]) => (
            <tr key={plan} className="border-t border-navy-200">
              <th scope="row" className="py-3 font-medium">{plan}</th>
              <td className="px-2 py-3 text-center">{range}</td>
              <td className="py-3 text-right font-bold">{price}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 border-t border-navy-200 pt-4 text-sm text-navy-700">
        <p>Start free. When you need more than five active members, email us with your department name and member count to upgrade.</p>
        <a className="mt-2 inline-block break-all font-semibold text-fire underline" href="mailto:EMSCodeSim@gmail.com?subject=ResponderRoadmap%20Account%20Upgrade">EMSCodeSim@gmail.com</a>
      </div>
      <a className="mt-4 inline-block text-sm font-semibold text-fire underline lg:hidden" href="#create-department">Back to free signup ↑</a>
    </aside>
  );
}

function RegisterContent() {
  const router = useRouter();
  const search = useSearchParams();
  const invitationToken = search.get("invite") || "";
  const joinCode = search.get("code")?.trim().toUpperCase() || "";
  const openAccountCreation = isOpenAccountCreationAvailable();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [departmentName, setDepartmentName] = useState("");
  const [departmentShifts, setDepartmentShifts] = useState<string[]>([]);
  const [shift, setShift] = useState(search.get("shift") || "");
  const [shiftLoading, setShiftLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDepartment, setPendingDepartment] = useState<string | null>(null);
  const [existingAccountJoin, setExistingAccountJoin] = useState(false);

  useEffect(() => {
    if (!joinCode || invitationToken) return;
    setShiftLoading(true);
    api<{ departmentName: string; shifts: string[] }>("auth/department-code", {
      method: "POST",
      body: JSON.stringify({ joinCode }),
    }).then((result) => {
      setDepartmentName(result.departmentName);
      setDepartmentShifts(result.shifts || []);
      setShift((current) => current && (result.shifts || []).includes(current) ? current : (result.shifts || []).length === 1 ? result.shifts[0] : "");
    }).catch((err) => setError(err instanceof ApiError ? err.message : "Unable to load department shifts."))
      .finally(() => setShiftLoading(false));
  }, [joinCode, invitationToken]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setExistingAccountJoin(false);
    try {
      const result = await api<{ approvalPending?: boolean; departmentName?: string }>("auth/register", {
        method: "POST",
        body: JSON.stringify({ name, email, password, invitationToken, joinCode, shift: joinCode && !invitationToken ? shift : undefined, organizationName: !invitationToken && !joinCode ? organizationName : undefined, acquisitionSource: !invitationToken && !joinCode && ["starter-kit-2027", "ems-ce-planner-2027"].includes(search.get("source") ?? "") ? search.get("source") : undefined }),
      });
      if (result.approvalPending) {
        setPendingDepartment(result.departmentName || "your department");
        return;
      }
      // Only a new department setup gets the one-time welcome. The desk checks the authenticated role.
      if (!invitationToken && !joinCode) {
        try { sessionStorage.setItem("responder-ai-registration-welcome", "1"); } catch { /* Storage may be unavailable. */ }
      }
      // Invited members go straight to their workspace. New department owners get a guided first-run checklist.
      router.push(!invitationToken && !joinCode ? "/getting-started" : "/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create account.");
      setExistingAccountJoin(joinCode !== "" && err instanceof ApiError && err.status === 409);
    } finally {
      setBusy(false);
    }
  }

  const showRates = openAccountCreation && !invitationToken && !joinCode && !pendingDepartment;

  return (
    <div className={showRates ? "flex min-h-screen flex-col items-center justify-center gap-6 bg-canvas px-4 py-8 sm:px-6 lg:flex-row lg:items-start lg:py-12" : "flex min-h-screen items-center justify-center bg-canvas px-6 py-12"}>
      <div id="create-department" className="card w-full max-w-md scroll-mt-5 p-6">
        <Link href="/" className="mb-4 inline-block">
          <BrandMark size={56} alt="ResponderRoadmap" />
        </Link>

        {pendingDepartment ? (
          <div>
            <div className="kicker">Account created</div>
            <h1 className="display mt-1 text-4xl font-bold">Approval requested</h1>
            <div className="mt-5 rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-navy-700">
              Your request to join <strong>{pendingDepartment}</strong> was sent to its Training Officers. You cannot access department records until one of them approves you.
            </div>
            <p className="mt-4 text-sm text-navy-500">After approval, return to the app or website and sign in with the email and password you just created.</p>
            <Link href="/login" className="mt-5 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-navy-200 bg-white px-4 text-sm font-semibold text-navy-800 hover:bg-navy-50">Return to sign in</Link>
          </div>
        ) : invitationToken || joinCode ? (
          <>
            <div className="kicker">{invitationToken ? "Department invitation" : "Department code accepted"}</div>
            <h1 className="display mt-1 text-4xl font-bold">Create your account</h1>
            <p className="mt-2 text-sm text-navy-500">
              {invitationToken
                ? "This account will be connected to the department that invited you."
                : `Request access to ${departmentName || "your department"}. Your shift is optional and can be assigned by a Training Officer after approval.`}
            </p>
            <form onSubmit={onSubmit} className="mt-6 space-y-4">
              <Flash message={error} tone="danger" />
              {existingAccountJoin ? <Link href={`/login?next=${encodeURIComponent(`/join?code=${joinCode}`)}`} className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-navy-200 bg-white px-4 text-sm font-semibold text-navy-800 hover:bg-navy-50">Sign in and continue joining</Link> : null}
              <Field label="Full name">
                <Input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />
              </Field>
              <Field label="Email">
                <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
              </Field>
              <Field label="Password" hint="At least 8 characters.">
                <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
              </Field>
              {joinCode && !invitationToken && (shiftLoading || departmentShifts.length > 0) ? <Field label="Department shift" hint="Optional — a Training Officer can assign or change this later.">
                <Select value={shift} onChange={(e) => setShift(e.target.value)} disabled={shiftLoading}>
                  <option value="">{shiftLoading ? "Loading department shifts…" : "Not assigned yet"}</option>
                  {departmentShifts.map((item) => <option key={item} value={item}>{item}</option>)}
                </Select>
              </Field> : null}
              {joinCode && !invitationToken && !shiftLoading && departmentShifts.length === 0 ? <p className="rounded-md border border-navy-200 bg-navy-50 p-3 text-sm text-navy-700">No shifts have been added yet. You can still create your account; a Training Officer can assign your shift later.</p> : null}
              <Button type="submit" className="w-full" disabled={busy || shiftLoading}>
                {busy ? "Creating…" : joinCode ? "Create account and request approval" : "Create account and join department"}
              </Button>
            </form>
          </>
        ) : !openAccountCreation ? (
          <div>
            <div className="kicker">Account access</div>
            <h1 className="display mt-1 text-4xl font-bold">Request an account</h1>
            <p className="mt-3 text-sm leading-6 text-navy-500">Open account creation has ended. Send an account request and you will be contacted about access.</p>
            <Link href="/department-interest?source=account-request" className="mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-md bg-fire px-4 text-sm font-semibold text-white hover:bg-fire-dark">Send account request</Link>
            <Link href="/login" className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-md border border-navy-200 bg-white px-4 text-sm font-semibold text-navy-800 hover:bg-navy-50">Return to log in</Link>
          </div>
        ) : (
          <>
            <div className="kicker">Free account creation</div>
            <h1 className="display mt-1 text-4xl font-bold">Create your department account</h1>
            <p className="mt-3 text-sm text-navy-500">Create a department account free for up to five active members. No credit card is required.</p>
            <a href="#department-pricing" className="mt-2 inline-block text-sm font-semibold text-fire underline lg:hidden">View annual pricing for 6–200 members ↓</a>
            <form onSubmit={onSubmit} className="mt-6 space-y-4">
              <Flash message={error} tone="danger" />
              <Field label="Organization or department name"><Input value={organizationName} onChange={(e) => setOrganizationName(e.target.value)} minLength={2} maxLength={180} required placeholder="Your fire department or training company" /></Field>
              <Field label="Your full name"><Input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></Field>
              <Field label="Work email"><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></Field>
              <Field label="Password" hint="At least 8 characters."><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoComplete="new-password" /></Field>
              <Button type="submit" className="w-full" disabled={busy}>{busy ? "Creating…" : "Create free account"}</Button>
            </form>
            <div className="mt-5 border-t border-navy-200 pt-5 text-sm text-navy-600">
              <p className="font-semibold">Joining an existing department?</p>
              <p className="mt-1">Members use their department invitation or join code. Creating a new organization does not grant access to any existing department.</p>
              <div className="mt-3 flex flex-wrap gap-4">
                <Link href="/join" className="font-semibold text-fire">Enter join code</Link>
                <Link href="/login" className="font-semibold text-fire">Sign in</Link>
              </div>
            </div>
          </>
        )}
      </div>
      {showRates && <DepartmentRates />}
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="flex min-h-screen items-center justify-center bg-canvas">Loading…</div>}>
      <RegisterContent />
    </Suspense>
  );
}
