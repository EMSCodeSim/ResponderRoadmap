type TrainingPerson = { userId: string; user: { name: string } };
type TrainingSheetQueueRow = {
  id: string;
  title: string;
  status: string;
  rmsStatus: string;
  startsAt: Date;
  endsAt: Date | null;
  instructorApprovedAt: Date | null;
  createdById: string;
  createdBy: { name: string };
  proctors: TrainingPerson[];
  roster: Array<{ attendance: string }>;
};

/** No state changes: point the officer at the next step in the existing workflow. */
export function trainingOfficerNextAction(row: TrainingSheetQueueRow, viewerId: string, now: Date) {
  const page = `/classes/${encodeURIComponent(row.id)}`;
  const next = `${page}#training-next-action`;
  const roster = `${page}#training-roster`;
  if (row.rmsStatus === "RMS_ENTERED" || row.status === "CANCELLED") return null;

  const base = { targetId: row.id, title: row.title, dueAt: row.startsAt };
  if (row.status === "COMPLETE" && row.rmsStatus === "AWAITING_ENTRY") {
    return { ...base, id: `training:${row.id}`, kind: "RMS_ENTRY", priority: "HIGH", reason: "Approved and ready for RMS entry", owner: "Training Officer", actionLabel: "Open RMS entry", href: next, waiting: false } as const;
  }
  if (!["ACTIVE", "DRAFT", "COMPLETE"].includes(row.status) || (row.status === "DRAFT" && row.startsAt > now)) return null;

  const ownedByViewer = row.createdById === viewerId || row.proctors.some((person) => person.userId === viewerId);
  const owner = ownedByViewer ? "You" : row.proctors[0]?.user.name || row.createdBy.name;
  const waiting = !ownedByViewer;
  const unmarked = row.roster.filter((entry) => entry.attendance === "REGISTERED").length;
  const reason = row.status === "DRAFT" ? "Draft has not started"
    : !row.roster.length ? "No one is on the roster"
    : unmarked ? `${unmarked} attendance ${unmarked === 1 ? "mark" : "marks"} missing`
    : row.status === "COMPLETE" && !row.instructorApprovedAt ? "Instructor approval needed"
    : !row.endsAt ? "Training end time is missing"
    : "Review results and finish closeout";
  const atRoster = row.status !== "DRAFT" && (!row.roster.length || unmarked > 0);
  const actionLabel = waiting ? "Open sheet" : row.status === "DRAFT" ? "Open draft"
    : atRoster ? "Open roster" : row.status === "COMPLETE" ? "Review approval" : "Open closeout";
  return { ...base, id: `training:${row.id}`, kind: "TRAINING_SHEET", priority: unmarked ? "HIGH" : "NORMAL", reason, owner, actionLabel, href: atRoster ? roster : next, waiting } as const;
}
