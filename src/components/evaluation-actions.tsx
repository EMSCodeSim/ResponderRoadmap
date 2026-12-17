"use client";

import { Button, Field, TextArea } from "@/components/ui";
import { TASKBOOK_ATTESTATION_TEXT } from "@/lib/taskbook-attestation";

export type EvaluationDecision = "APPROVED" | "NEEDS_REMEDIATION" | "NOT_EVALUATED";

export function EvaluationActions({ note, setNote, attested, setAttested, busy, blocked, evaluate }: {
  note: string;
  setNote: (value: string) => void;
  attested: boolean;
  setAttested: (value: boolean) => void;
  busy: boolean;
  blocked: boolean;
  evaluate: (decision: EvaluationDecision) => void;
}) {
  return <>
    <Field label="Evaluator comments">
      <TextArea value={note} onChange={(e) => setNote(e.target.value)} />
    </Field>

    <label
      id="field-evaluation-attestation"
      className="mt-4 flex cursor-pointer items-start gap-3 rounded-md border border-navy-200 bg-navy-50 p-4"
    >
      <input
        type="checkbox"
        className="mt-1 h-5 w-5 shrink-0"
        checked={attested}
        onChange={(e) => setAttested(e.target.checked)}
      />
      <span>
        <span className="block font-semibold text-navy-900">I verify this completion</span>
        <span className="mt-1 block text-xs leading-relaxed text-navy-600">{TASKBOOK_ATTESTATION_TEXT}</span>
      </span>
    </label>

    <div className="mt-4 grid gap-3 sm:grid-cols-3">
      <Button
        className="min-h-16 text-base"
        variant="success"
        disabled={busy || !attested || blocked}
        onClick={() => evaluate("APPROVED")}
      >
        Approve & Sign
      </Button>
      <Button className="min-h-16 text-base" variant="danger" disabled={busy} onClick={() => evaluate("NEEDS_REMEDIATION")}>
        Return for Improvement
      </Button>
      <Button className="min-h-16 text-base" variant="secondary" disabled={busy} onClick={() => evaluate("NOT_EVALUATED")}>
        Not Evaluated
      </Button>
    </div>

  </>;
}
