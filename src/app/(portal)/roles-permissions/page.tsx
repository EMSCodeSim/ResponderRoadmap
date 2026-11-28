"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { Badge, Card, PageHeader } from "@/components/ui";

type RolePermission = { role: string; label: string; permissions: string[] };

const PERMISSION_LABELS: Record<string, string> = {
  "dashboard.read": "View dashboard",
  "members.read": "View member records",
  "members.write": "Manage member records",
  "roles.write": "Change member roles",
  "taskbooks.read": "View Task Books",
  "taskbooks.write": "Create and edit Task Books",
  "taskbooks.publish": "Publish Task Books",
  "assignments.read": "View assignments",
  "assignments.write": "Create and assign training",
  "signoff.review": "Review authorized evaluations",
  "evaluators.manage": "Manage evaluator access",
  "classes.read": "View Training Sheets",
  "classes.write": "Create and manage classes",
  "classes.proctor": "Proctor assigned classes",
  "credentials.read": "View certification records",
  "credentials.write": "Manage certification records",
  "reports.read": "View department reports",
  "department.read": "View department settings",
  "department.write": "Change department settings",
  "invitations.write": "Manage enrollment and invitations",
  "notes.write": "Manage department notes",
};

export default function RolesPermissionsPage() {
  const [roles, setRoles] = useState<RolePermission[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<RolePermission[]>("role-permissions").then(setRoles).catch((reason) => setError(reason instanceof Error ? reason.message : "Unable to load role permissions.")); }, []);

  return <div>
    <PageHeader kicker="People & access" title="Roles & permissions" description="Read-only preview of the permissions the server enforces for each department role." />
    {error ? <p role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
    {!roles.length && !error ? <p className="text-sm text-navy-500">Loading permissions…</p> : null}
    <div className="grid gap-4 lg:grid-cols-2">
      {roles.map((role) => <Card key={role.role} className="p-5">
        <h2 className="display text-xl font-bold">{role.label}</h2>
        {role.role === "COMPANY_OFFICER" ? <p className="mt-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900">Member, certification and training record access is limited to the officer&apos;s assigned shift. Company Officers cannot change roles or department settings or approve official qualifications.</p> : null}
        {role.role === "DEPARTMENT_ADMINISTRATOR" ? <p className="mt-2 text-sm text-navy-600">Full department administration, including authorized role changes, configuration, and security management.</p> : null}
        {role.role === "TRAINING_OFFICER" ? <p className="mt-2 text-sm text-navy-600">Department-wide training administration and reporting. Role changes and department security settings remain restricted.</p> : null}
        <ul className="mt-4 space-y-2">
          {Object.entries(PERMISSION_LABELS).map(([permission, label]) => <li key={permission} className="flex items-center justify-between gap-3 border-b border-navy-100 py-2 text-sm">
            <span>{label}</span><Badge tone={role.permissions.includes(permission) ? "current" : "neutral"}>{role.permissions.includes(permission) ? "Allowed" : "Not allowed"}</Badge>
          </li>)}
        </ul>
      </Card>)}
    </div>
  </div>;
}
