"use client";

import { useRef, useState } from "react";
import { trackOnce } from "@/lib/analytics";
import { TrackedLink } from "@/components/marketing/TrackedLink";
import styles from "./landing.module.css";

type Stage = "book" | "review" | "returned" | "final" | "approved";

const headings: Record<Stage, string> = {
  book: "One check ride left to review",
  review: "Check ride 3 of 3",
  returned: "More practice requested",
  final: "Ready for department review",
  approved: "Qualified to drive Engine 24",
};

export function TaskBookDemo() {
  const [stage, setStage] = useState<Stage>("book");
  const record = useRef<HTMLDivElement>(null);
  const count = stage === "final" || stage === "approved" ? 5 : 4;

  function show(next: Stage) {
    setStage(next);
    if (next === "review") trackOnce("task_book_demo_started");
    if (next === "approved") trackOnce("task_book_demo_completed");
    // Keep the next decision in view for keyboard and small-screen users.
    requestAnimationFrame(() => record.current?.focus());
  }

  return (
    <div className={styles.record} ref={record} tabIndex={-1} role="group" aria-labelledby="demo-step">
      <div className={styles.member}>
        <strong>A. Reyes</strong>
        <span aria-live="polite">{count} of 5 signed off</span>
      </div>
      <progress aria-label="Task Book sign-offs" max={5} value={count} />
      <h3 id="demo-step">{headings[stage]}</h3>
      {stage === "book" && (
        <>
          <dl>
            <div><dt>Apparatus inspection</dt><dd>Signed off</dd></div>
            <div><dt>Cone course</dt><dd>Signed off</dd></div>
            <div><dt>Check rides 1 and 2</dt><dd>Signed off</dd></div>
            <div><dt>Check ride 3</dt><dd>Needs review</dd></div>
          </dl>
          <button type="button" onClick={() => show("review")}>Review check ride 3 →</button>
        </>
      )}
      {stage === "review" && (
        <>
          <p><strong>Evaluator notes · Dec 12</strong></p>
          <p>Reyes completed the assigned route without coaching, checked clearance at each turn and parked the engine with a spotter.</p>
          <p>The department requires a complete route and parking without coaching.</p>
          <div className={styles.choices}>
            <button type="button" onClick={() => show("final")}>Sign off ride</button>
            <button type="button" className={styles.secondary} onClick={() => show("returned")}>Request more practice</button>
          </div>
        </>
      )}
      {stage === "returned" && (
        <>
          <p>Reyes keeps the first four sign-offs. The third ride stays open for another attempt, and the training officer can see who needs follow-up.</p>
          <p><strong>Driver qualification pending</strong></p>
          <button type="button" onClick={() => show("review")}>Review the ride again</button>
        </>
      )}
      {stage === "final" && (
        <>
          <p>You signed off the third ride. All five requirements are complete. Reyes still needs department approval to drive.</p>
          <p><strong>Now act as the training officer.</strong> In this example, all required credentials are current.</p>
          <button type="button" onClick={() => show("approved")}>Approve qualification</button>
        </>
      )}
      {stage === "approved" && (
        <>
          <p>The department has approved Reyes as a Driver / Operator. The member record shows all five sign-offs and the final decision.</p>
          <TrackedLink href="/register?source=task-book-demo" event="signup_clicked">Create a free account for your crew →</TrackedLink>
        </>
      )}
      {stage !== "book" && (
        <button type="button" className={styles.reset} onClick={() => show("book")}>Start over</button>
      )}
    </div>
  );
}
