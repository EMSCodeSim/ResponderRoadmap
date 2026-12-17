"use client";

import Link from "next/link";
import { formatDate, formatDateTime } from "@/lib/dates";
import { assignmentStatusLabel } from "@/lib/progress";
import { requirementStateLabel } from "@/lib/taskbook";
import { Badge, Card, ProgressBar, assignmentTone } from "@/components/ui";
import type { AssignmentGrading, GradeValues } from "@/lib/assignment-grading";

type Assignment = {
  id: string;
  memberName: string;
  taskBookTitle: string;
  assignmentKind: "TASK_BOOK" | "TRAINING_TASK";
  templateId: string;
  progress: number;
  complete: number;
  totalRequired: number;
  pendingApproval: number;
  status: string;
  dueDate: string | null;
};


export function TaskBookProgressCard({ row, onOpen }: {
  row: Omit<Assignment, "assignmentKind" | "templateId">;
  onOpen?: () => void;
}) {
  const actionClass = "ml-auto inline-flex min-h-10 items-center font-semibold text-fire underline";
  return (
    <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-bold text-navy-950">{row.memberName}</p>
                <p className="mt-1 text-sm text-navy-600">{row.taskBookTitle}</p>
              </div>
              <Badge tone={assignmentTone(row.status)}>{assignmentStatusLabel(row.status)}</Badge>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <ProgressBar value={row.progress} />
              <span className="text-xs text-navy-500">{row.complete} of {row.totalRequired} required tasks approved</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-navy-600">
              {row.pendingApproval > 0 ? <span className="font-semibold text-warn">{row.pendingApproval} awaiting approval</span> : null}
              {row.dueDate ? <span>Due {formatDate(row.dueDate)}</span> : null}
              {onOpen ? <button type="button" className={actionClass} onClick={onOpen}>Open member progress →</button> :
                <Link className={actionClass} href={`/assignments/${row.id}`}>Open member progress →</Link>}
            </div>
          </Card>
  );
}

type Completion = {
  status: string;
  memberNotes: string;
  submittedAt: string | null;
  completedAt: string | null;
  repetitionCount: number;
  signOffs: Array<{
    id: string;
    result: string;
    notes: string;
    signedAt: string;
    evaluatorName: string;
    approvalLevel: string;
  }>;
  attempts: Array<{
    id: string;
    result: string;
    comments: string;
    gradingValues?: GradeValues | null;
    signedAt: string;
    evaluatorName: string;
  }>;
};


export type AssignmentSectionsData = {
  assignmentGrading?: AssignmentGrading | null;
  sections: Array<{
    id: string;
    title: string;
    description: string;
    complete: number;
    total: number;
    requirements: Array<{
      id: string;
      title: string;
      description: string;
      isRequired: boolean;
      repetitionsRequired: number;
      completion: Completion | null;
    }>;
  }>;
};


function requirementTone(status: string) {
  if (status === "APPROVED") return "current" as const;
  if (status === "SUBMITTED") return "warn" as const;
  if (status === "RETURNED") return "danger" as const;
  if (status === "IN_PROGRESS") return "info" as const;
  return "neutral" as const;
}

function human(value: string) {
  return value.replaceAll("_", " ").toLowerCase();
}


export function AssignmentSections({ data }: { data: AssignmentSectionsData }) {
  return (<div className="mt-5 space-y-4">
      {data.sections.map((section) => <Card key={section.id} className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="display text-2xl font-bold">{section.title}</h2>{section.description ? <p className="mt-1 text-sm text-navy-600">{section.description}</p> : null}</div><span className="text-sm font-semibold">{section.complete} / {section.total} approved</span></div>
        <div className="mt-4 divide-y divide-navy-100 border-t border-navy-100">
          {section.requirements.map((requirement) => {
            const completion = requirement.completion;
            const status = completion?.status || "NOT_STARTED";
            return <article key={requirement.id} className="py-4">
              <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-semibold text-navy-950">{requirement.title}</h3>{requirement.description ? <p className="mt-1 text-sm text-navy-600">{requirement.description}</p> : null}<p className="mt-1 text-xs text-navy-500">{requirement.isRequired ? "Required" : "Optional"} · {completion?.repetitionCount || 0} / {requirement.repetitionsRequired || 1} repetitions approved</p></div><Badge tone={requirementTone(status)}>{requirementStateLabel(status)}</Badge></div>
              {completion ? <div className="mt-3 rounded-md bg-navy-50 p-3 text-sm">
                <div className="grid gap-2 sm:grid-cols-2"><p><span className="font-semibold">Submitted:</span> {formatDateTime(completion.submittedAt)}</p><p><span className="font-semibold">Finalized:</span> {formatDateTime(completion.completedAt)}</p></div>
                {completion.memberNotes ? <p className="mt-2"><span className="font-semibold">Member notes:</span> {completion.memberNotes}</p> : null}
                {completion.signOffs.length ? <div className="mt-3"><p className="text-xs font-bold uppercase text-navy-500">Approval history</p><ul className="mt-1 space-y-1">{completion.signOffs.map((sign) => <li key={sign.id}>{sign.evaluatorName} · {human(sign.approvalLevel)} · {human(sign.result)} · {formatDateTime(sign.signedAt)}{sign.notes ? ` — ${sign.notes}` : ""}</li>)}</ul></div> : null}
                {completion.attempts.length ? <div className="mt-3"><p className="text-xs font-bold uppercase text-navy-500">Evaluation attempts</p><ul className="mt-1 space-y-1">{completion.attempts.map((attempt) => <li key={attempt.id}>{attempt.evaluatorName} · {human(attempt.result)} · {formatDateTime(attempt.signedAt)}{attempt.comments ? ` — ${attempt.comments}` : ""}{attempt.gradingValues && data.assignmentGrading ? <ul className="ml-3">{data.assignmentGrading.fields.map((field) => attempt.gradingValues?.[field.id] ? <li key={field.id}>{field.label}: {attempt.gradingValues[field.id]}{field.type === "PERCENT" ? "%" : ""}</li> : null)}</ul> : null}</li>)}</ul></div> : null}
              </div> : null}
            </article>;
          })}
        </div>
      </Card>)}
    </div>);
}
