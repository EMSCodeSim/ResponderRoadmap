"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TaskBookProgressCard, AssignmentSections } from "@/components/task-book-record";
import { EvaluationActions, type EvaluationDecision } from "@/components/evaluation-actions";
import { Button, Card } from "@/components/ui";
import { TrackedLink } from "@/components/marketing/TrackedLink";
import { trackOnce } from "@/lib/analytics";

const dates = ["2026-06-03T18:15:00Z", "2026-06-07T18:15:00Z", "2026-06-10T18:15:00Z"];
const title = "Driver / Operator Task Book";
const member = "Alex Morgan";
const submittedAt = "2026-06-10T18:00:00Z";

export function TaskBookDemo() {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [attested, setAttested] = useState(false);
  const [decision, setDecision] = useState<EvaluationDecision | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  const approved = decision === "APPROVED";
  const returned = decision === "NEEDS_REMEDIATION";
  const pending = !approved && !returned;
  const row = {
    id: "sample", memberName: member, taskBookTitle: title,
    progress: approved ? 100 : 67, complete: approved ? 3 : 2,
    totalRequired: 3, pendingApproval: pending ? 1 : 0,
    status: approved ? "COMPLETE" : returned ? "IN_PROGRESS" : "AWAITING_SIGN_OFF",
    dueDate: null,
  };
  const section = {
    id: "driving", title: "Road check rides", description: "",
    complete: row.complete, total: 3,
    requirements: [1, 2, 3].map((ride) => ({
      id: String(ride), title: `Supervised check ride ${ride}`,
      description: "", isRequired: true, repetitionsRequired: 1,
      completion: {
        status: ride < 3 || approved ? "APPROVED" : returned ? "RETURNED" : "SUBMITTED",
        memberNotes: ride < 3 ? "" : "Third check ride completed on Engine 24 with Lt. Lee.",
        submittedAt: ride === 3 ? submittedAt : null, completedAt: ride <= row.complete ? dates[ride - 1] : null,
        repetitionCount: ride <= row.complete ? 1 : 0,
        signOffs: ride <= row.complete ? [{
          id: String(ride), result: "APPROVED", approvalLevel: "EVALUATOR",
          notes: ride === 3 ? note : "", evaluatorName: "Sam Lee",
          signedAt: dates[ride - 1],
        }] : [],
        attempts: ride === 3 && decision && !approved ? [{
          id: "attempt", result: decision, comments: note,
          evaluatorName: "Sam Lee", signedAt: "2026-06-10T18:15:00Z",
        }] : [],
      },
    })),
  };
  function reset() {
    setNote(""); setAttested(false); setDecision(null);
  }
  return <>
    <TaskBookProgressCard row={row} onOpen={() => {
      trackOnce("task_book_demo_started");
      setOpen(true);
    }} />
    {open && createPortal(
      <dialog ref={dialog} onClose={() => setOpen(false)}
        aria-labelledby="sample-book-title"
        className="m-auto max-h-[92dvh] w-[94%] max-w-4xl overflow-auto overscroll-contain rounded-xl bg-canvas p-4 text-navy-900 backdrop:bg-navy-950/60 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="sample-book-title" className="display text-2xl font-bold">{member} · {title}</h2>
            <p className="text-sm text-navy-600">Practice only. No signature or department record is saved. Use fictional comments.</p>
          </div>
          <Button variant="secondary" onClick={() => dialog.current?.close()}>Close</Button>
        </div>
        <AssignmentSections data={{ sections: [section] }} />
        <Card className="mt-4 p-4">
          {decision ? <>
            <p role="status" className="font-semibold">{approved ? "All three rides approved." : returned ? "Returned for improvement. Two rides remain approved." : "No sign-off recorded. The ride still needs review."}</p>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Button variant="secondary" onClick={reset}>Start over</Button>
              <TrackedLink href="/register?source=task-book-demo" event="signup_clicked" className="font-semibold text-fire underline">Create Free Account →</TrackedLink>
            </div>
          </> : <EvaluationActions note={note} setNote={setNote} attested={attested}
            setAttested={setAttested} busy={false} blocked={false}
            evaluate={(result) => {
              setDecision(result);
              trackOnce("task_book_demo_completed");
            }} />}
        </Card>
      </dialog>, document.body)}
  </>;
}
