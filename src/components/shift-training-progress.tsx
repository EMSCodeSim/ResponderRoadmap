"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Card, ProgressBar, Select } from "@/components/ui";
import { drillDraftHref } from "@/lib/drill-draft";
import { memberProgressPath } from "@/lib/routes";
import { summarizeShiftTrainingProgress, type TrainingProgressMember } from "@/lib/shift-training-progress";

export function ShiftTrainingProgress({ rows, year, failed, retry }: {
  rows: TrainingProgressMember[] | undefined;
  year: number | undefined;
  failed: boolean;
  retry: () => void;
}) {
  const requirements = useMemo(() => rows ? summarizeShiftTrainingProgress(rows) : [], [rows]);
  const [requirementId, setRequirementId] = useState("");
  const [shiftKey, setShiftKey] = useState<string | null>(null);
  const current = requirements.find((entry) => entry.id === requirementId) ?? requirements[0];
  const selected = current?.shifts.find((shift) => shift.key === shiftKey && shift.expected > 0);

  const draftHref = current?.skillTitle && selected
    ? drillDraftHref(current.skillTitle, selected.members.filter((member) => !member.met).map((member) => member.id))
    : null;

  return <Card className="mb-4 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="kicker">DEPARTMENT HEALTH{year ? ` · ${year}` : ""}</div>
        <h2 className="display mt-1 text-xl font-bold">Training progress by shift</h2>
        <p className="mt-1 text-sm text-navy-600">See how many members have met an annual training target. Select a shift to see who still needs it.</p>
      </div>
      <Link href="/reports?type=training-gaps" className="inline-flex min-h-10 items-center text-sm font-semibold text-fire underline">Open Training Gaps report</Link>
    </div>
    {failed ? <div className="mt-4 flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-danger">Shift progress couldn’t load. Completion is unknown.</p>
      <Button variant="secondary" onClick={retry}>Retry shift progress</Button>
    </div> : !rows ? <p role="status" className="mt-4 text-sm text-navy-600">Loading shift progress…</p>
    : !current ? <div className="mt-4 rounded-md bg-navy-50 p-3 text-sm text-navy-700">
      No annual hour targets or required skills apply to active members yet. <Link href="/training-expectations" className="font-semibold text-fire underline">Review Training Expectations</Link>
    </div> : <>
      <div className="mt-4 max-w-2xl">
        <label htmlFor="shift-training-target" className="mb-1 block text-sm font-semibold">Training target</label>
        <Select id="shift-training-target" value={current.id} onChange={(event) => { setRequirementId(event.target.value); setShiftKey(null); }}>
          {(["hours", "skill"] as const).map((kind) => {
            const options = requirements.filter((entry) => entry.kind === kind);
            return options.length ? <optgroup key={kind} label={kind === "hours" ? "Annual hour targets" : "Required skills"}>
              {options.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
            </optgroup> : null;
          })}
        </Select>
      </div>
      <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {current.shifts.map((shift) => {
          const copy = <><span className="block break-words font-bold text-navy-950">{shift.label}</span>
            <span className="mt-1 block text-sm text-navy-700">{shift.expected ? `${shift.met} of ${shift.expected} met` : "No members expected"}</span></>;
          if (!shift.expected) return <div key={shift.key} className="rounded-md border border-navy-200 bg-navy-50 p-3">{copy}</div>;
          return <button key={shift.key} type="button" aria-expanded={selected?.key === shift.key} aria-controls="shift-target-members"
            className={`rounded-md border p-3 text-left hover:border-fire focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fire ${selected?.key === shift.key ? "border-fire bg-fire/5" : "border-navy-200"}`}
            onClick={() => setShiftKey(selected?.key === shift.key ? null : shift.key)}>
            {copy}
            <span className="mt-2 block" aria-hidden="true"><ProgressBar value={Math.floor(shift.met / shift.expected * 100)} /></span>
            <span className="mt-2 block text-sm font-semibold text-fire">{selected?.key === shift.key ? "Hide members" : shift.met < shift.expected ? `View members · ${shift.expected - shift.met} still need it` : "View members"}</span>
          </button>;
        })}
      </div>
      <div id="shift-target-members" aria-live="polite">
        {selected ? <section className="mt-4 border-t border-navy-200 pt-3" aria-labelledby="shift-target-members-title">
          <h3 id="shift-target-members-title" className="font-bold">{selected.label} · {selected.met} of {selected.expected} met</h3>
          {draftHref ? <div className="mt-2 flex flex-wrap items-center gap-3">
            <Link href={draftHref} prefetch={false} className="inline-flex min-h-11 items-center rounded-md bg-fire px-4 text-sm font-semibold text-white hover:bg-fire-dark">Create Drill</Link>
            <p className="text-sm text-navy-600">Review the skill and the {selected.expected - selected.met} still needing it before assigning.</p>
          </div> : null}
          <ul className="mt-2 divide-y divide-navy-100">{selected.members.map((member) => <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <Link href={memberProgressPath(member.id, current.kind === "hours" ? "training-history" : "task-books")} className="inline-flex min-h-10 items-center break-words text-sm font-semibold text-fire underline">{member.name}</Link>
            <div className="flex flex-wrap items-center gap-2 text-sm text-navy-700">{member.detail} <Badge tone={member.met ? "current" : "warn"}>{member.met ? "Met" : "Needs attention"}</Badge></div>
          </li>)}</ul>
        </section> : null}
      </div>
      <p className="mt-3 text-xs text-navy-600">Only active members covered by this target count. {current.kind === "hours" ? "Hours come from completed Training Sheets with attendance marked Present." : "A passing result or approved sign-off counts unless the report flags an evaluation for follow-up. This is not an operational clearance."}</p>
    </>}
  </Card>;
}
