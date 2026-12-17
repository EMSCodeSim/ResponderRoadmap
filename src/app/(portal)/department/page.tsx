"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { CopyInviteText } from "@/components/CopyInviteText";
import { departmentInviteText, personalInviteText } from "@/lib/member-invite-copy";
import { api, ApiError } from "@/lib/api";
import { ROLE_LABELS, type Role } from "@/lib/constants";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Select } from "@/components/ui";

type Department = {
  name: string;
  plan?: string;
  publicId: string;
  joinCode: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  timezone: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  requireApproval: boolean;
  evaluationEscalationHours: number;
  trainingSheetRequiredFieldsJson: string;
  agencyType: string;
  operationalCapabilitiesJson: string;
  customCapabilitiesJson: string;
  enabledFeaturesJson: string;
};

type Invitation = { id: string; email: string | null; token: string; role: string; status: string; expiresAt: string };
type Member = { id: string; name: string; role: Role; status: string; rank: string | null };

const AGENCY_TYPES = [["FIRE", "Fire department"], ["EMS", "EMS-only agency"], ["FIRE_EMS", "Fire & EMS"], ["RESCUE", "Rescue agency"], ["TRAINING", "Training organization"]] as const;
const CAPABILITIES = [
  ["STRUCTURAL_FIRE","Structural fire"],["WILDLAND","Wildland fire"],["EMS_BLS","EMS — BLS"],["EMS_ALS","EMS — ALS"],["HAZMAT","HazMat"],["DRIVER_APPARATUS","Driver / apparatus"],
  ["TECHNICAL_RESCUE","Technical rescue"],["ROPE_HIGH_ANGLE","High-angle / rope rescue"],["SWIFT_WATER","Swift water rescue"],["DIVE","Dive rescue"],["TRENCH","Trench rescue"],["CONFINED_SPACE","Confined space"],["COLLAPSE","Structural collapse"],["ARFF","Airport / ARFF"]
] as const;

const OPTIONAL_FEATURES = [
  ["CLASSES", "Classes and QR attendance", "Organize classes and training attendance."],
  ["TRAINING_GAPS", "Training gaps", "Highlight department-wide training needs."],
  ["QUALIFICATIONS", "Qualifications", "Track operational role readiness."],
  ["CREDENTIALS", "Credentials", "Manage certification records and expirations."],
  ["REPORTS", "Reports", "View department training reports."],
] as const;

const TRAINING_SHEET_FIELDS = [
  ["TITLE", "Training title"], ["DATE", "Date / start time"], ["END_TIME", "End time"], ["INSTRUCTOR", "Instructor / proctor"],
  ["CATEGORY", "Training category"], ["HOURS", "Training / credit hours"], ["LOCATION", "Location"], ["DESCRIPTION", "Description / objectives"],
  ["ATTENDANCE", "Member roster / attendance"], ["RANK", "Member rank"], ["STATION", "Station"], ["SHIFT", "Shift"], ["RESULT", "Result / completion status"], ["NOTES", "Member notes"],
] as const;

export default function DepartmentPage() {
  const [dept, setDept] = useState<Department | null>(null);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [email, setEmail] = useState("");
  const [preparedInvite, setPreparedInvite] = useState<Invitation | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [role, setRole] = useState<Role>("MEMBER");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [profileFeedback, setProfileFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const origin = typeof window === "undefined" ? "" : window.location.origin;

  async function load() {
    setDept(await api<Department>("department"));
    setInvites(await api<Invitation[]>("invitations"));
    const payload = await api<{ members: Member[] }>("members");
    setMembers(payload.members);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function save(confirmAgencyProfile = false) {
    if (!dept) return;
    setProfileFeedback(null);
    setError("");
    setMessage("");
    try {
      const trainingSheetRequiredFields = (() => { try { const value = JSON.parse(dept.trainingSheetRequiredFieldsJson || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } })();
      const operationalCapabilities = (() => { try { const value = JSON.parse(dept.operationalCapabilitiesJson || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } })();
      const customCapabilities = (() => { try { const value = JSON.parse(dept.customCapabilitiesJson || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } })();
      const enabledFeatures = JSON.parse(dept.enabledFeaturesJson || "[]");
      await api("department", { method: "PATCH", body: JSON.stringify({ ...dept, trainingSheetRequiredFields, operationalCapabilities, customCapabilities, enabledFeatures, confirmAgencyProfile }) });
      if (confirmAgencyProfile) setProfileFeedback({ text: "Department profile confirmed and saved." });
      else setMessage("Department settings saved.");
    } catch (err) {
      const text = err instanceof ApiError ? err.message : "Unable to save.";
      if (confirmAgencyProfile) setProfileFeedback({ text, error: true });
      else setError(text);
    }
  }

  async function invite(event: FormEvent) {
    event.preventDefault();
    setInviteBusy(true);
    setError(null);
    setMessage(null);
    setPreparedInvite(null);
    try {
      const result = await api<Invitation>("invitations", { method: "POST", body: JSON.stringify({ email, role, manual: true }) });
      setPreparedInvite(result);
      setEmail("");
      setMessage("Personal invitation created. No email was sent.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create the invitation.");
    } finally {
      setInviteBusy(false);
    }
  }

  async function changeRole(id: string, nextRole: Role) {
    await api(`members/${id}`, { method: "PATCH", body: JSON.stringify({ role: nextRole }) });
    await load();
  }

  if (!dept) return <p className="text-navy-500">Loading department…</p>;
  const enabledFeatures: string[] = (() => { try { const value = JSON.parse(dept.enabledFeaturesJson || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } })();
  const toggleFeature = (feature: string) => setDept({ ...dept, enabledFeaturesJson: JSON.stringify(enabledFeatures.includes(feature) ? enabledFeatures.filter(item => item !== feature) : [...enabledFeatures, feature]) });
  const requiredTrainingFields: string[] = (() => { try { const value = JSON.parse(dept.trainingSheetRequiredFieldsJson || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } })();
  const toggleTrainingField = (field: string) => setDept({ ...dept, trainingSheetRequiredFieldsJson: JSON.stringify(requiredTrainingFields.includes(field) ? requiredTrainingFields.filter((item) => item !== field) : [...requiredTrainingFields, field]) });
  const capabilities: string[] = (() => { try { const value = JSON.parse(dept.operationalCapabilitiesJson || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } })();
  const toggleCapability = (value: string) => setDept({ ...dept, operationalCapabilitiesJson: JSON.stringify(capabilities.includes(value) ? capabilities.filter((item) => item !== value) : [...capabilities, value]) });
  const customCapabilities: string[] = (() => { try { const value = JSON.parse(dept.customCapabilitiesJson || "[]"); return Array.isArray(value) ? value : []; } catch { return []; } })();

  return (
    <div>
      <PageHeader kicker="Organization" title={dept.name} description="Department settings, join code, invitations, and roles." />
      <Flash message={error} tone="danger" />
      <div className="mb-4">
        <Flash message={message} tone="current" />
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="p-5 xl:col-span-2">
          <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="grid gap-4 md:grid-cols-2">
            <Field label="Department name">
              <Input value={dept.name} onChange={(e) => setDept({ ...dept, name: e.target.value })} />
            </Field>
            <Field label="Department ID">
              <Input value={dept.publicId} disabled />
            </Field>
            <Field label="Address">
              <Input value={dept.address ?? ""} onChange={(e) => setDept({ ...dept, address: e.target.value })} />
            </Field>
            <Field label="City">
              <Input value={dept.city ?? ""} onChange={(e) => setDept({ ...dept, city: e.target.value })} />
            </Field>
            <Field label="State">
              <Input value={dept.state ?? ""} onChange={(e) => setDept({ ...dept, state: e.target.value })} />
            </Field>
            <Field label="ZIP">
              <Input value={dept.zip ?? ""} onChange={(e) => setDept({ ...dept, zip: e.target.value })} />
            </Field>
            <Field label="Time zone">
              <Input value={dept.timezone} onChange={(e) => setDept({ ...dept, timezone: e.target.value })} />
            </Field>
            <Field label="Contact phone">
              <Input value={dept.contactPhone ?? ""} onChange={(e) => setDept({ ...dept, contactPhone: e.target.value })} />
            </Field>
            <Field label="Contact email">
              <Input value={dept.contactEmail ?? ""} onChange={(e) => setDept({ ...dept, contactEmail: e.target.value })} />
            </Field>
            <Field label="Escalate pending evaluations after (hours)">
              <Input
                type="number"
                min={1}
                max={720}
                value={dept.evaluationEscalationHours}
                onChange={(e) => setDept({ ...dept, evaluationEscalationHours: Number(e.target.value) || 168 })}
              />
            </Field>
            <div id="agency-profile" className="md:col-span-2 scroll-mt-4 rounded-lg border border-navy-200 p-4">
              <div className="font-semibold text-navy-900">What does your department do?</div>
              <p className="mt-1 text-sm text-navy-500">Review the agency type and select at least one service your department provides. Confirm this profile to complete the first onboarding milestone.</p>
              <div className="mt-4 max-w-md"><Field label="Agency type"><Select value={dept.agencyType} onChange={(e) => setDept({...dept, agencyType:e.target.value})}>{AGENCY_TYPES.map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></Field></div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{CAPABILITIES.map(([value,label])=><label key={value} className="flex min-h-10 items-center gap-2 rounded-md bg-navy-50 px-3 text-sm"><input type="checkbox" checked={capabilities.includes(value)} onChange={()=>toggleCapability(value)}/>{label}</label>)}</div>
              <div className="mt-4"><Field label="Other specialties" hint="Comma-separated department-specific capabilities."><Input value={customCapabilities.join(", ")} onChange={(e)=>setDept({...dept,customCapabilitiesJson:JSON.stringify(e.target.value.split(",").map(v=>v.trim()).filter(Boolean))})} placeholder="Ice rescue, mountain rescue, bike medic…" /></Field></div>
              <div className="mt-4 flex flex-wrap items-center gap-4">
                <Button type="button" onClick={(event) => { if (event.currentTarget.form?.reportValidity()) void save(true); }}>Confirm and save profile</Button>
                <Link href="/getting-started" className="text-sm font-semibold text-fire underline">Back to Getting Started</Link>
              </div>
              {profileFeedback ? <p className="mt-2 text-sm" role={profileFeedback.error ? "alert" : "status"}>{profileFeedback.text}</p> : null}
            </div>
            <div className="md:col-span-2 rounded-lg border border-navy-200 p-4">
              <div className="font-semibold text-navy-900">Optional department features</div>
              <p className="mt-1 text-sm text-navy-500">Choose which optional tools your department uses. Turning one off preserves existing records. Assignments, evaluations, approvals, and audit records remain essential and cannot be disabled.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">{OPTIONAL_FEATURES.map(([key, title, description]) => <label key={key} className="flex gap-3 rounded-md bg-navy-50 p-3 text-sm"><input type="checkbox" checked={enabledFeatures.includes(key)} onChange={() => toggleFeature(key)} /><span><strong className="block">{title}</strong><span className="text-navy-500">{description}</span></span></label>)}</div>
            </div>
            <div className="md:col-span-2 rounded-lg border border-navy-200 p-4">
              <div className="font-semibold text-navy-900">Required RMS training-sheet fields</div>
              <p className="mt-1 text-sm text-navy-500">Select the information your department needs before a Digital Training Sheet can be completed for transfer to your current RMS or records system.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {TRAINING_SHEET_FIELDS.map(([value, label]) => <label key={value} className="flex min-h-10 items-center gap-2 rounded-md bg-navy-50 px-3 text-sm"><input type="checkbox" checked={requiredTrainingFields.includes(value)} onChange={() => toggleTrainingField(value)} />{label}</label>)}
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm md:col-span-2">
              <input type="checkbox" checked={dept.requireApproval} onChange={(e) => setDept({ ...dept, requireApproval: e.target.checked })} />
              Require approval when members join by code
            </label>
            <Button type="submit">Save department</Button>
          </form>
        </Card>
        <Card id="add-people" className="scroll-mt-4 p-5">\n          <div className="kicker">Add your people</div>\n          <p className="mt-1 text-sm text-navy-500">You do not need to build the whole roster now. Add one person or share the join code and keep moving.</p>\n          <div className="mt-4 text-xs font-bold uppercase tracking-wide text-navy-500">Join department</div>
          <div className="display mt-2 text-4xl font-bold tracking-wide">{dept.joinCode}</div>
          <p className="mt-2 text-sm text-navy-500">
            Members open ResponderRoadmap, choose My Department, Join Department, and enter this code.
          </p>
          <p className="mt-2 text-sm text-navy-600">Paste the invitation into your own email or text. Anyone using the join code must be approved by a Training Officer.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <CopyInviteText label="Copy invite and code" text={origin ? departmentInviteText(origin, dept.name, dept.joinCode) : ""} />
            <CopyInviteText label="Copy code only" text={dept.joinCode} variant="secondary" />
          </div>
          <form onSubmit={invite} className="mt-6 space-y-3">
            <p className="text-sm text-navy-600">A personal link is for one recipient and a specific role. No email is sent by Roadmap.</p>
            <Field label="Recipient email for a personal invitation">
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@metrofire.gov" required />
            </Field>
            <Field label="Role">
              <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {Object.entries(ROLE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" variant="secondary" disabled={inviteBusy}>{inviteBusy ? "Creating…" : "Create personal invitation to copy"}</Button>
          </form>
          {preparedInvite && origin ? <div className="mt-3"><CopyInviteText key={preparedInvite.token} label="Copy personal invitation" text={personalInviteText(origin, dept.name, preparedInvite.token, preparedInvite.email)} /></div> : null}
          <ul className="mt-4 space-y-2 text-sm">
            {invites.map((invite) => (
              <li key={invite.id} className="rounded-md bg-navy-50 p-2">
                <div className="font-semibold">{invite.email || "Open link"}</div>
                <div className="text-xs text-navy-500">{ROLE_LABELS[invite.role as Role]} · {invite.status.toLowerCase()}</div>
                {origin && invite.status === "PENDING" && new Date(invite.expiresAt).getTime() > Date.now() ? <div className="mt-1"><CopyInviteText key={invite.token} label="Copy personal invitation" text={personalInviteText(origin, dept.name, invite.token, invite.email)} variant="secondary" /></div> : null}
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card className="mt-6">
        <div className="p-4">
          <h2 className="display text-2xl font-bold">Roles</h2>
          <p className="text-sm text-navy-500">Member, Evaluator, Training Officer, and Department Administrator are enforced on the server, not only in the UI.</p>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Rank</th>
                <th>Status</th>
                <th>Role</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id}>
                  <td className="font-semibold">{member.name}</td>
                  <td>{member.rank}</td>
                  <td>
                    <Badge tone={member.status === "ACTIVE" ? "current" : "warn"}>{member.status.toLowerCase()}</Badge>
                  </td>
                  <td>
                    <Select value={member.role} onChange={(e) => changeRole(member.id, e.target.value as Role)}>
                      {Object.entries(ROLE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </Select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
