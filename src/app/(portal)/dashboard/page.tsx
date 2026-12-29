"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ShiftTrainingProgress } from "@/components/shift-training-progress";
import { IsoTrainingReadinessCard } from "@/components/iso-training-readiness";
import type { TrainingProgressMember } from "@/lib/shift-training-progress";
import { Badge, Button, Card, Input, PageHeader, ProgressBar, Select } from "@/components/ui";
import { relativeTime } from "@/lib/dates";
import { operationalStatusTone, type OperationalStatus } from "@/lib/member-status";
import { createAssignmentPath, createTaskBookPath, memberProgressPath } from "@/lib/routes";

type ShiftTrainingRecord = {
  classId: string;
  date: string;
  title: string;
  category: string;
  hours: number;
  memberId: string;
  memberName: string;
  shift: string | null;
  instructor: string;
};

type ShiftTrainingPeriod = "day" | "week" | "month";

type TodayItem = {
  id?: string;
  assignmentId?: string;
  memberId: string;
  memberName: string;
  station?: string | null;
  shift?: string | null;
  requirementTitle?: string;
  taskBookTitle: string;
  submittedAt?: string | null;
  dueDate?: string | null;
  percent?: number;
  reason?: string;
  href: string;
};

type WorkItem = {
  id: string;
  title: string;
  percent: number;
  status: string;
  dueDate?: string | null;
  href: string;
  detail?: string;
};

type WorkQueueItem = {
  id: string;
  kind: "MEMBER_APPROVAL" | "ROLE_APPROVAL" | "ASSIGNMENT" | "EVALUATION" | "TRAINING_SHEET" | "RMS_ENTRY" | "CREDENTIAL";
  priority: "URGENT" | "HIGH" | "NORMAL";
  title: string;
  reason: string;
  owner: string;
  actionLabel: string;
  href: string;
  dueAt?: string | null;
};

type WorkQueue = { items: WorkQueueItem[]; count: number; waitingItems?: WorkQueueItem[] };
type QueueStatus = "loading" | "ready" | "error";

type InstructorClass = { id: string; title: string; startsAt: string; endsAt?: string | null; location?: string | null; status: string; rosterCount: number; presentCount: number; completeCount: number; href: string };
type DepartmentClass = { id: string; title: string; startsAt: string; location: string; status: string; rosterCount: number; completeCount: number };

type Dashboard = {
  personal?: boolean;
  canViewTrainingReports?: boolean;
  instructor?: boolean;
  instructorHome?: { nextClass: InstructorClass | null; upcoming: InstructorClass[]; inProgress: InstructorClass[]; recentlyCompleted: InstructorClass[] };
  summary: {
    activeMembers: number;
    activeTaskBooks: number;
    activeAssignments?: number;
    awaitingSignOff: number;
    awaitingEvaluation?: number;
    expiringSoon: number;
    certificateIssues?: number;
    overdueRequirements: number;
    overdueMembers?: number;
    needsAttention?: number;
    stalledOver30?: number;
    completedThisMonth?: number;
    membersAssigned?: number;
    averageCompletion?: number;
    currentMembers?: number;
    pendingJoinRequests?: number;
  };
  evaluatorCoverage?: { approvedEvaluatorCount: number; pendingCount: number; escalatedCount: number; escalationHours: number; oldestPendingAt: string | null };
  today?: {
    joinRequests: TodayItem[];
    joinRequestTotal: number;
    signOffs: TodayItem[];
    signOffTotal: number;
    followUp: TodayItem[];
    followUpTotal?: number;
    dueSoon: TodayItem[];
    dueSoonTotal?: number;
    certificates: TodayItem[];
    certificateTotal: number;
  };
  memberProgress?: Array<{
    id: string;
    name: string;
    currentWork: string;
    percent: number;
    lastActivity: string | null;
    dueDate: string | null;
    status: OperationalStatus;
    activeAssignments: number;
    pendingApproval: number;
    overdue: number;
    stalledDays: number;
    evaluationEscalated: boolean;
    nextRequirement: string | null;
    attentionReason: string;
    nextActionLabel: string;
    nextActionHref: string;
    href: string;
    recentSharedActivity: { title: string; category: string; timestamp: string } | null;
  }>;
  doThisNext?: WorkItem | null;
  work?: {
    needsAction: WorkItem[];
    inProgress: WorkItem[];
    waiting: WorkItem[];
    completed: WorkItem[];
  };
  attention: Array<{ tone: string; text: string; href: string }>;
  taskBookProgress: Array<{
    id: string;
    title: string;
    assignedMembers: number;
    averageProgress: number;
    complete: number;
    overdue: number;
    waitingSignOff: number;
  }>;
};

type HomeGapReport = {
  year: number;
  allRows: TrainingProgressMember[];
  coverageByCategory: Array<{ category: string; targetHours: number; recordedHours: number; membersExpected: number; membersBelowTarget: number; membersWithRecordedHours: number }>;
  topicCoverageByRequirement: Array<{ templateId: string; templateTitle: string; topic: string; expectedMembers: number; membersUncovered: number; membersLimited: number; membersNeedingFollowUp: number; practiceCount: number; passCount: number }>;
};

type MemberQualification = { id: string; name: string; status: string; requirementsMet: boolean; authorization: { restriction?: string | null; reviewDate?: string | null } | null };
type MemberCredential = { id: string; credentialName: string; expirationDate: string | null; doesNotExpire: boolean; health?: string; verificationStatus?: string };

export default function DashboardPage() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [workQueue, setWorkQueue] = useState<WorkQueue | null>(null);
  const [queueStatus, setQueueStatus] = useState<QueueStatus>("loading");
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setError(null);
    setData(await api<Dashboard>("dashboard"));
  }, []);

  const loadWorkQueue = useCallback(async () => {
    setQueueStatus("loading");
    try {
      setWorkQueue(await api<WorkQueue>("app/work-queue?view=training_officer"));
      setQueueStatus("ready");
    } catch {
      setWorkQueue(null);
      setQueueStatus("error");
    }
  }, []);

  useEffect(() => {
    void loadDashboard().catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to load dashboard."));
    void loadWorkQueue();
  }, [loadDashboard, loadWorkQueue]);

  if (error && !data) {
    return (
      <Card className="p-5">
        <h1 className="text-xl font-bold">Unable to load Home</h1>
        <p role="alert" className="mt-2 text-sm text-danger">{error}</p>
        <Button className="mt-4" onClick={() => void loadDashboard().catch((err: unknown) => setError(err instanceof Error ? err.message : "Unable to retry."))}>Retry</Button>
      </Card>
    );
  }
  if (!data) return <p className="text-navy-500">Loading dashboard…</p>;

  return (
    <div>
      <PageHeader
        kicker="Home"
        title={data.instructor ? "My Training Events" : data.personal ? "My Training" : "Training Command Center"}
        description={
          data.instructor
            ? "Teach, take attendance, evaluate skills, and finish the training record."
              : data.personal
              ? "Your next training step, Task Books, Assignments, and evaluations waiting for review."
              : "See the department’s priorities, training needs, and next actions in one place."
        }
        actions={
          data.instructor ? <Link href="/classes?quick=1"><Button>Create Training</Button></Link> : data.personal ? undefined : (
            <>
              <Link href="/classes?quick=1"><Button>Create Training</Button></Link>
              <Link href={createTaskBookPath()}><Button>Create Task Book</Button></Link>
              <Link href={createAssignmentPath()}><Button variant="secondary">Create Assignment</Button></Link>
            </>
          )
        }
      />

      {data.instructor ? (
        <>{queueStatus === "ready" ? <CanonicalWorkQueue queue={workQueue} /> : <QueueLoadNotice status={queueStatus} retry={loadWorkQueue} />}<InstructorHome data={data} /></>
      ) : data.personal ? (
        <>{queueStatus === "ready" ? <CanonicalWorkQueue queue={workQueue} /> : <QueueLoadNotice status={queueStatus} retry={loadWorkQueue} />}<MemberHome data={data} /></>
      ) : (
        <TrainingOfficerHome data={data} workQueue={workQueue} queueStatus={queueStatus} retry={loadWorkQueue} />
      )}

    </div>
  );
}

function QueueLoadNotice({ status, retry }: { status: QueueStatus; retry: () => void }) {
  return <Card className="p-5">
    <h2 className="display text-xl font-bold">Needs my action</h2>
    {status === "error" ? <div className="mt-2 flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-danger">Couldn’t load your action list. Your remaining work is unknown.</p>
      <Button variant="secondary" onClick={retry}>Retry action list</Button>
    </div> : <p role="status" className="mt-2 text-sm text-navy-600">Loading your action list…</p>}
  </Card>;
}

function OfficerActionRows({ items }: { items: WorkQueueItem[] }) {
  return <ul className="divide-y divide-navy-100">{items.map((item) => (
    <li key={item.id} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-3">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="break-words font-semibold text-navy-950">{item.title}</span>
          {item.priority === "URGENT" ? <Badge tone="danger">Urgent</Badge> : null}
        </div>
        <p className="mt-1 text-sm text-navy-700">{item.reason}</p>
        <p className="mt-1 text-xs text-navy-500">Owner: {item.owner}</p>
      </div>
      <Link href={item.href} className="inline-flex min-h-11 items-center rounded-md border border-navy-200 bg-white px-3 text-sm font-semibold text-fire hover:bg-navy-50">{item.actionLabel} →</Link>
    </li>
  ))}</ul>;
}

function TrainingOfficerHome({ data, workQueue, queueStatus, retry }: { data: Dashboard; workQueue: WorkQueue | null; queueStatus: QueueStatus; retry: () => void }) {
  const priorityRank: Record<WorkQueueItem["priority"], number> = { URGENT: 0, HIGH: 1, NORMAL: 2 };
  const now = Date.now();
  const credentialItems: WorkQueueItem[] = (data.today?.certificates ?? [])
    .filter((item) => item.reason !== "Required certificate missing")
    .map((item) => {
      const dueAt = item.dueDate ? new Date(item.dueDate).getTime() : null;
      const expired = dueAt !== null && dueAt < now;
      const dueWithin30Days = dueAt !== null && dueAt <= now + 30 * 86_400_000;
      const needsDate = !item.dueDate;
      return {
        id: `credential:${item.memberId}:${item.taskBookTitle}`,
        kind: "CREDENTIAL",
        priority: expired ? "URGENT" : needsDate || dueWithin30Days ? "HIGH" : "NORMAL",
        title: item.taskBookTitle,
        reason: `${item.memberName} · ${item.reason || (needsDate ? "Needs expiration date" : "Certificate needs review")}`,
        owner: "Training Officer",
        actionLabel: needsDate ? "Add expiration date" : "Review certificate",
        href: item.href,
        dueAt: item.dueDate,
      };
    });
  const dueTime = (iso?: string | null) => iso && Number.isFinite(Date.parse(iso)) ? Date.parse(iso) : Number.MAX_SAFE_INTEGER;
  const items = [...(workQueue?.items ?? []), ...credentialItems].sort((a, b) =>
    priorityRank[a.priority] - priorityRank[b.priority] || dueTime(a.dueAt) - dueTime(b.dueAt) || a.title.localeCompare(b.title),
  );
  const waiting = workQueue?.waitingItems ?? [];
  const immediate = items.slice(0, 5);
  const trainingAnalysis = useTrainingAnalysis(data.canViewTrainingReports === true);
  return <div className="space-y-6">
    <section id="needs-attention" className="grid gap-4 scroll-mt-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,1fr)]">
      {queueStatus === "ready" ? <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="kicker">DO · Needs Attention</div>
            <h2 className="display text-2xl font-bold">Needs my action</h2>
          </div>
          <Badge tone={items.some((item) => item.priority === "URGENT") ? "danger" : "neutral"}>{items.length} open</Badge>
        </div>
        {immediate.length ? <OfficerActionRows items={immediate} /> : <p className="mt-3 text-sm text-navy-600">Nothing currently needs your action.</p>}
        {items.length > immediate.length ? <details className="mt-2 border-t border-navy-100 pt-3">
          <summary className="min-h-10 cursor-pointer text-sm font-semibold text-fire">Show {items.length - immediate.length} more actions</summary>
          <OfficerActionRows items={items.slice(immediate.length)} />
        </details> : null}
        {workQueue?.waitingItems ? <details className="mt-4 rounded-md border border-navy-200 bg-navy-50/30 p-3">
          <summary className="flex min-h-10 cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold">
            <span>Waiting on someone else</span><Badge tone="neutral">{waiting.length}</Badge>
          </summary>
          {waiting.length ? <OfficerActionRows items={waiting} /> : <p className="py-2 text-sm text-navy-600">No assigned work is waiting on another person.</p>}
        </details> : null}
      </Card> : <QueueLoadNotice status={queueStatus} retry={retry} />}

      <Card className="p-5">
        <div className="kicker">DEPARTMENT AT A GLANCE</div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <DashboardMetric label="Active members" value={data.summary.activeMembers} href="/members" />
          <DashboardMetric label="Credential issues" value={data.summary.certificateIssues ?? data.summary.expiringSoon} href="/certifications" tone="danger" />
          {queueStatus === "ready" && workQueue ? <DashboardMetric label="Evaluations needing me" value={workQueue.items.filter((item) => item.kind === "EVALUATION").length} href="/evaluate?view=needs_me" tone="warn" /> : null}
        </div>
      </Card>
    </section>

    <ActivationChecklist data={data} />

    {data.canViewTrainingReports ? <section>
      <ShiftTrainingProgress rows={trainingAnalysis.report?.allRows} year={trainingAnalysis.report?.year} failed={trainingAnalysis.failed} retry={trainingAnalysis.retry} />
      <ShiftTrainingHours />
    </section> : null}

    {data.canViewTrainingReports ? <IsoTrainingReadinessCard /> : null}

    {data.memberProgress ? <PeopleToFollowUp rows={data.memberProgress} /> : null}

    <UpcomingTrainingHome />

    {data.canViewTrainingReports ? <TrainingGapsHome {...trainingAnalysis} /> : null}

    <section className="space-y-6">
      <WorkInProgress taskBooks={data.taskBookProgress} />
      <EvaluatorCoverage coverage={data.evaluatorCoverage} />
    </section>

  </div>;
}

function DashboardMetric({ label, value, href, tone = "default" }: { label: string; value: string | number; href: string; tone?: "default" | "warn" | "danger" }) {
  const color = tone === "danger" && Number(value) > 0 ? "text-red-700" : tone === "warn" && Number(value) > 0 ? "text-amber-700" : "text-navy-950";
  return <Link href={href} className="rounded-lg border border-navy-200 bg-navy-50/60 p-3 hover:border-fire">
    <div className={`text-2xl font-bold ${color}`}>{value}</div>
    <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-navy-500">{label}</div>
  </Link>;
}

function UpcomingTrainingHome() {
  const [rows, setRows] = useState<DepartmentClass[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    api<DepartmentClass[]>("classes")
      .then((result) => { if (active) setRows(result); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt]);
  const now = Date.now();
  const upcoming = (rows ?? [])
    .filter((row) => !["COMPLETE", "CANCELLED"].includes(row.status) && new Date(row.startsAt).getTime() >= now)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime())
    .slice(0, 3);
  return <Card className="p-5">
    <div className="flex items-start justify-between gap-3">
      <div><div className="kicker">UPCOMING TRAINING</div><h2 className="display mt-1 text-xl font-bold">What’s scheduled next</h2></div>
      <Link href="/classes" className="text-sm font-semibold text-fire underline">View calendar →</Link>
    </div>
    {failed ? <div className="mt-4 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-navy-600">Scheduled training couldn’t load.</p><Button variant="secondary" onClick={() => { setFailed(false); setAttempt((value) => value + 1); }}>Retry schedule</Button></div> : rows === null ? <p role="status" className="mt-4 text-sm text-navy-500">Loading scheduled training…</p> : upcoming.length ? <ul className="mt-4 divide-y divide-navy-100">
      {upcoming.map((item) => <li key={item.id} className="py-3 first:pt-0 last:pb-0">
        <Link href={`/classes/${item.id}`} className="group flex items-center justify-between gap-4">
          <span><span className="block font-bold text-navy-950 group-hover:text-fire">{item.title}</span><span className="mt-1 block text-sm text-navy-500">{new Date(item.startsAt).toLocaleString()}{item.location ? ` · ${item.location}` : ""}</span></span>
          <span className="shrink-0 text-sm font-semibold text-navy-600">{item.rosterCount} enrolled</span>
        </Link>
      </li>)}
    </ul> : <div className="mt-4 rounded-lg border border-navy-200 bg-navy-50 p-4 text-sm text-navy-600">No upcoming training is scheduled. <Link href="/classes?quick=1" className="font-semibold text-fire underline">Create an event</Link>.</div>}
  </Card>;
}

function WorkInProgress({ taskBooks }: { taskBooks: Dashboard["taskBookProgress"] }) {
  const active = taskBooks.filter((item) => item.assignedMembers > item.complete).sort((a, b) => b.waitingSignOff - a.waitingSignOff || b.overdue - a.overdue).slice(0, 3);
  return <Card className="p-5">
    <div className="flex items-start justify-between gap-3"><div><div className="kicker">WORK IN PROGRESS</div><h2 className="display mt-1 text-xl font-bold">Active Task Books</h2></div><Link href="/task-book-progress" className="text-sm font-semibold text-fire underline">View all →</Link></div>
    {active.length ? <ul className="mt-4 space-y-4">{active.map((item) => <li key={item.id}>
      <div className="flex items-center justify-between gap-3"><span className="font-semibold text-navy-950">{item.title}</span><span className="text-sm text-navy-500">{item.averageProgress}%</span></div>
      <div className="mt-2"><ProgressBar value={item.averageProgress} /></div>
      <div className="mt-1 text-xs text-navy-500">{item.assignedMembers} assigned · {item.waitingSignOff} waiting sign-off · {item.overdue} overdue</div>
    </li>)}</ul> : <p className="mt-4 text-sm text-navy-500">No active Task Books are assigned.</p>}
  </Card>;
}

function CanonicalWorkQueue({ queue }: { queue: WorkQueue | null }) {
  const items = queue?.items ?? [];
  const priorityRank: Record<WorkQueueItem["priority"], number> = { URGENT: 0, HIGH: 1, NORMAL: 2 };
  const categories: Array<{ kind: WorkQueueItem["kind"]; title: string }> = [
    { kind: "MEMBER_APPROVAL", title: "Member approvals" },
    { kind: "ROLE_APPROVAL", title: "Role approvals" },
    { kind: "EVALUATION", title: "Review now" },
    { kind: "ASSIGNMENT", title: "Follow up" },
    { kind: "TRAINING_SHEET", title: "Training Sheets to complete" },
    { kind: "RMS_ENTRY", title: "Enter in RMS" },
    { kind: "CREDENTIAL", title: "Certificate issues" },
  ];
  const groupedItems = categories
    .map((category) => ({
      ...category,
      items: items
        .filter((item) => item.kind === category.kind)
        .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]),
    }))
    .filter((category) => category.items.length > 0)
    .sort((a, b) => {
      const aPriority = Math.min(...a.items.map((item) => priorityRank[item.priority]));
      const bPriority = Math.min(...b.items.map((item) => priorityRank[item.priority]));
      return aPriority - bPriority;
    });

  return (
    <section id="needs-attention" className="mb-6 scroll-mt-6" aria-labelledby="today-priorities-title">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="kicker">DO · Needs Attention</div>
            <h2 id="today-priorities-title" className="display mt-1 text-xl font-bold">
              {items.length ? `${items.length} ${items.length === 1 ? "item" : "items"} need action` : "You’re caught up"}
            </h2>
          </div>
          {items.length ? <Badge tone={items.some((item) => item.priority === "URGENT") ? "danger" : "warn"}>{items.length} open</Badge> : <Badge tone="info">No action needed</Badge>}
        </div>
        {items.length ? (
          <div className="mt-4 grid gap-2 md:grid-cols-2">
            {groupedItems.map((category) => (
              <details key={category.kind} className="group rounded-lg border border-navy-200 bg-white open:shadow-sm md:col-span-2">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-4 py-3 hover:bg-navy-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fire [&::-webkit-details-marker]:hidden">
                  <span className="font-bold text-navy-950">{category.title}</span>
                  <span className="flex items-center gap-3">
                    <Badge tone={category.items.some((item) => item.priority === "URGENT") ? "danger" : "neutral"}>{category.items.length}</Badge>
                    <span aria-hidden="true" className="text-lg font-bold text-navy-400 transition-transform group-open:rotate-180">⌄</span>
                  </span>
                </summary>
                <div className="grid gap-3 border-t border-navy-100 p-3 sm:grid-cols-2">
                  {category.items.map((item) => (
                    <article key={item.id} className={`rounded-lg border p-3 ${item.priority === "URGENT" ? "border-fire bg-red-50/40" : "border-navy-200"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-bold text-navy-950">{item.title}</h4>
                        <Badge tone={item.priority === "URGENT" ? "danger" : item.priority === "HIGH" ? "warn" : "neutral"}>{item.priority.toLowerCase()}</Badge>
                      </div>
                      <p className="mt-2 text-sm text-navy-600">{item.reason}</p>
                      <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-navy-500">Owner: {item.owner}</p>
                      <Link href={item.href} className="mt-3 inline-flex min-h-10 items-center rounded-md bg-fire px-3 py-2 text-sm font-semibold text-white hover:bg-fire/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fire">
                        {item.actionLabel} →
                      </Link>
                    </article>
                  ))}
                </div>
              </details>
            ))}
          </div>
        ) : <div className="mt-5 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-900">No assignments, evaluations, Training Sheets, or RMS entries currently require your action.</div>}
      </Card>
    </section>
  );
}

function useTrainingAnalysis(enabled: boolean) {
  const [report, setReport] = useState<HomeGapReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    api<HomeGapReport>("reports/training-gaps", { cache: "no-store" })
      .then((result) => {
        if (!active) return;
        if (!Array.isArray(result?.allRows)) setFailed(true);
        else setReport(result);
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [attempt, enabled]);

  const retry = () => { setFailed(false); setReport(null); setAttempt((value) => value + 1); };
  return { report, failed, retry };
}

function TrainingGapsHome({ report, failed, retry }: ReturnType<typeof useTrainingAnalysis>) {
  const opportunities = [
    ...(report?.topicCoverageByRequirement
      .filter((row) => row.membersNeedingFollowUp > 0)
      .map((row) => ({
        key: `competency-${row.templateId}-${row.topic}`,
        title: row.topic,
        kind: "Competency signal",
        detail: `${row.membersNeedingFollowUp} member${row.membersNeedingFollowUp === 1 ? " has" : "s have"} a documented evaluation follow-up signal in ${row.templateTitle}. Targeted practice and reassessment can confirm improvement.`,
        action: "View Analysis",
        href: "/reports?type=training-gaps",
        impact: row.membersNeedingFollowUp * 3,
      })) ?? []),
    ...(report?.coverageByCategory
      .filter((row) => row.membersBelowTarget > 0)
      .map((row) => ({
        key: `frequency-${row.category}`,
        title: row.category.replaceAll("_", " "),
        kind: "Frequency gap",
        detail: `${row.membersBelowTarget} of ${row.membersExpected} expected members are below their individual annual hour targets.`,
        action: "Assign Training",
        href: createAssignmentPath(),
        impact: row.membersBelowTarget * 2,
      })) ?? []),
    ...(report?.topicCoverageByRequirement
      .filter((row) => row.membersUncovered > 0)
      .map((row) => ({
        key: `exposure-${row.templateId}-${row.topic}`,
        title: row.topic,
        kind: "Exposure gap",
        detail: `${row.membersUncovered} of ${row.expectedMembers} expected members have no practice recorded for ${row.topic} this year. This is a record gap, not proof that practice did not occur.`,
        action: "Schedule Training Event",
        href: "/classes",
        impact: row.membersUncovered,
      })) ?? []),
  ].sort((a, b) => b.impact - a.impact).slice(0, 3);

  return <Card className="my-6 border-amber-300 bg-amber-50/40 p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="kicker">PLAN · Training Opportunities</div>
        <h2 className="display mt-1 text-2xl font-bold">What should we train on next?</h2>
        <p className="mt-1 max-w-3xl text-sm text-navy-600">Based on department training and evaluation records, these areas may deserve attention next. A training opportunity does not automatically mean a member is not ready.</p>
      </div>
      <Link href="/skill-mastery"><Button variant="secondary">View Training Insights →</Button></Link>
    </div>

    {failed ? (
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-navy-600">Training analysis couldn’t load.</p>
        <Button variant="secondary" onClick={retry}>Retry training analysis</Button>
      </div>
    ) : !report ? (
      <p role="status" className="mt-4 text-sm text-navy-500">Loading training analysis…</p>
    ) : opportunities.length === 0 ? (
      <div className="mt-4 rounded-md border border-amber-200 bg-white p-4 text-sm text-navy-600">No clear training opportunities are being flagged from current records.</div>
    ) : (
      <ul className="mt-4 grid gap-3 lg:grid-cols-3">
        {opportunities.map((item) => (
          <li key={item.key} className="rounded-md border border-amber-200 bg-white p-4">
            <div className="text-xs font-bold uppercase tracking-wide text-amber-700">{item.kind}</div>
            <div className="mt-1 font-bold text-navy-950">{item.title}</div>
            <p className="mt-2 text-sm text-navy-600">{item.detail}</p>
            <Link href={item.href} className="mt-3 inline-flex text-sm font-semibold text-fire underline">{item.action} →</Link>
          </li>
        ))}
      </ul>
    )}
  </Card>;
}

function ShiftTrainingHours() {
  const [records, setRecords] = useState<ShiftTrainingRecord[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [period, setPeriod] = useState<ShiftTrainingPeriod>("week");
  const [selectedShift, setSelectedShift] = useState<"A" | "B" | "C" | null>(null);

  useEffect(() => {
    let active = true;
    const now = new Date();
    const years = now.getMonth() === 0 ? [now.getFullYear() - 1, now.getFullYear()] : [now.getFullYear()];
    Promise.all(years.map((year) => api<{ records: ShiftTrainingRecord[] }>(`reports/training-hours?year=${year}`)))
      .then((reports) => {
        if (active) setRecords(reports.flatMap((report) => report.records));
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const now = new Date();
  const start = shiftTrainingPeriodStart(period, now);
  const periodRecords = records.filter((record) => {
    const date = new Date(record.date);
    return date >= start && date <= now && normalizeTrainingShift(record.shift) !== null;
  });
  const shifts = (["A", "B", "C"] as const).map((shift) => {
    const shiftRecords = periodRecords.filter((record) => normalizeTrainingShift(record.shift) === shift);
    return {
      shift,
      hours: shiftRecords.reduce((total, record) => total + record.hours, 0),
      sessions: new Set(shiftRecords.map((record) => record.classId)).size,
      attendees: new Set(shiftRecords.map((record) => record.memberId)).size,
    };
  });
  const periodLabel = period === "day" ? "Today" : period === "week" ? "Last 7 days" : "This month";
  const selectedRecords = selectedShift
    ? periodRecords.filter((record) => normalizeTrainingShift(record.shift) === selectedShift)
    : [];
  const sessions = new Map<string, {
    classId: string;
    title: string;
    date: string;
    category: string;
    instructor: string;
    memberHours: number;
    attendees: Map<string, string>;
  }>();
  selectedRecords.forEach((record) => {
    const session = sessions.get(record.classId) ?? {
      classId: record.classId,
      title: record.title,
      date: record.date,
      category: record.category,
      instructor: record.instructor,
      memberHours: 0,
      attendees: new Map<string, string>(),
    };
    session.memberHours += record.hours;
    session.attendees.set(record.memberId, record.memberName);
    sessions.set(record.classId, session);
  });
  const selectedSessions = [...sessions.values()].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  return (
    <Card className="mb-6 p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="kicker">TRAINING HOURS · BY SHIFT</div>
          <h2 className="display mt-1 text-xl font-bold">Training by Shift</h2>
          <p className="mt-1 text-sm text-navy-600">Hours are totaled across attending members. Select a shift to see its completed training records.</p>
        </div>
        <div className="flex rounded-md border border-navy-200 p-1" role="group" aria-label="Training hours time frame">
          {([
            ["day", "Daily"],
            ["week", "Weekly"],
            ["month", "Monthly"],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={period === value}
              onClick={() => setPeriod(value)}
              className={`min-h-10 rounded px-3 text-sm font-semibold ${period === value ? "bg-navy-900 text-white" : "text-navy-700 hover:bg-navy-50"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {loaded && !loadError ? <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {shifts.map((item) => (
          <button
            key={item.shift}
            type="button"
            aria-pressed={selectedShift === item.shift}
            onClick={() => setSelectedShift(selectedShift === item.shift ? null : item.shift)}
            className={`rounded-lg border p-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fire ${selectedShift === item.shift ? "border-fire bg-fire/5" : "border-navy-200 bg-white hover:border-fire"}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-navy-950">Shift {item.shift}</span>
              <span className="text-sm font-semibold text-fire">{selectedShift === item.shift ? "Selected" : "View records →"}</span>
            </div>
            <div className="mt-2 text-2xl font-bold text-navy-950">{formatTrainingHours(item.hours)} hrs</div>
            <div className="mt-1 text-sm text-navy-600">{item.sessions} completed {item.sessions === 1 ? "class" : "classes"} · {item.attendees} members</div>
          </button>
        ))}
      </div> : null}

      {!loaded ? <p role="status" className="mt-3 text-sm text-navy-500">Loading training hours…</p> : null}
      {loadError ? <p role="alert" className="mt-3 text-sm text-danger">Training hours could not be loaded. <Link href="/reports?type=training-hours" className="font-semibold underline">Open the training hours report →</Link></p> : null}

      {loaded && !loadError && selectedShift ? (
        <section className="mt-5 border-t border-navy-200 pt-4" aria-live="polite" aria-labelledby="shift-training-records-title">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="shift-training-records-title" className="font-bold text-navy-950">Shift {selectedShift} · {periodLabel}</h3>
            <span className="text-sm text-navy-500">{formatTrainingHours(shifts.find((item) => item.shift === selectedShift)?.hours ?? 0)} member-hours</span>
          </div>
          {selectedSessions.length ? (
            <ul className="mt-3 divide-y divide-navy-100">
              {selectedSessions.map((session) => {
                const names = [...session.attendees.values()];
                return (
                  <li key={session.classId} className="py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <Link href={`/reports/class-training-sheet/${session.classId}`} className="font-semibold text-navy-950 hover:text-fire hover:underline">
                          {session.title}
                        </Link>
                        <div className="mt-1 text-sm text-navy-600">{new Date(session.date).toLocaleDateString()} · {session.category.replaceAll("_", " ")} · Instructor: {session.instructor}</div>
                      </div>
                      <span className="text-sm font-semibold text-navy-700">{names.length} {names.length === 1 ? "member" : "members"} · {formatTrainingHours(session.memberHours)} member-hours</span>
                    </div>
                    <p className="mt-1 text-xs text-navy-500">Attended by {names.slice(0, 6).join(", ")}{names.length > 6 ? ` and ${names.length - 6} more` : ""}</p>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-3 rounded-md bg-navy-50 p-3 text-sm text-navy-600">
              No completed training records for Shift {selectedShift} {periodLabel.toLowerCase()}.
            </p>
          )}
        </section>
      ) : null}
      <p className="mt-3 text-xs text-navy-500">Based on completed training sheets with members assigned to Shifts A, B, or C.</p>
    </Card>
  );
}

function shiftTrainingPeriodStart(period: ShiftTrainingPeriod, now: Date) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "week") start.setDate(start.getDate() - 6);
  if (period === "month") start.setDate(1);
  return start;
}

function normalizeTrainingShift(shift: string | null) {
  const normalized = shift?.trim().toUpperCase().replace(/\s*SHIFT$/, "");
  return normalized === "A" || normalized === "B" || normalized === "C" ? normalized : null;
}

function formatTrainingHours(hours: number) {
  return `${Number(hours.toFixed(2))}`;
}

function ActivationChecklist({ data }: { data: Dashboard }) {
  const hasPeople = data.summary.activeMembers > 1;
  const hasTaskBook = data.summary.activeTaskBooks > 0;
  const hasAssignment = (data.summary.activeAssignments ?? data.summary.membersAssigned ?? 0) > 0;
  const next = !hasPeople
    ? { title: "Add your first member", detail: "Invite someone so you can assign and track their training.", href: "/enrollment", action: "Add member" }
    : !hasTaskBook
      ? { title: "Create your first Task Book", detail: "Choose the qualifications and skills members will work toward.", href: createTaskBookPath(), action: "Create Task Book" }
      : !hasAssignment
        ? { title: "Assign your first Task Book", detail: "Give a member a clear starting point.", href: createAssignmentPath(), action: "Assign Task Book" }
        : null;
  if (!next) return null;
  return (
    <Card className="mb-6 p-5">
      <div className="kicker">GET STARTED · ONE NEXT STEP</div>
      <h2 className="display mt-1 text-xl font-bold">{next.title}</h2>
      <p className="mt-2 text-sm text-navy-600">{next.detail}</p>
      <Link href={next.href} className="mt-4 inline-flex min-h-11 items-center rounded-md bg-fire px-4 py-2 text-sm font-semibold text-white">{next.action} →</Link>
    </Card>
  );
}

function InstructorHome({ data }: { data: Dashboard }) {
  const home = data.instructorHome;
  if (!home) return null;
  const next = home.nextClass;
  const ClassRow = ({ item }: { item: InstructorClass }) => <Link href={item.href} className="block rounded-md border border-navy-200 p-4 hover:border-fire"><div className="flex flex-wrap items-start justify-between gap-2"><div><div className="font-bold">{item.title}</div><div className="mt-1 text-sm text-navy-500">{new Date(item.startsAt).toLocaleString()}{item.location ? ` · ${item.location}` : ""}</div></div><span className="text-sm font-semibold text-fire">Open Event →</span></div><div className="mt-3 text-xs text-navy-500">{item.rosterCount} registered · {item.presentCount} present · {item.completeCount} documented</div></Link>;
  return <div className="space-y-6">
    {next ? <Card className="border-fire/30 p-5"><div className="kicker">Next Training Event</div><h2 className="display mt-1 text-2xl font-bold">{next.title}</h2><p className="mt-2 text-sm text-navy-600">{new Date(next.startsAt).toLocaleString()}{next.location ? ` · ${next.location}` : ""}</p><p className="mt-2 text-sm text-navy-500">{next.rosterCount} registered · {next.presentCount} present · {next.completeCount} documented</p><Link href={next.href} className="mt-4 inline-flex min-h-11 items-center rounded-md bg-fire px-4 py-2 text-sm font-semibold text-white">Open Event →</Link></Card> : <Card className="p-5"><h2 className="display text-2xl font-bold">No upcoming Training Events</h2><p className="mt-2 text-sm text-navy-500">Create an event when you are ready to teach, take attendance, or use a QR roster.</p><Link href="/classes" className="mt-4 inline-flex text-sm font-semibold text-fire underline">Create Training Event</Link></Card>}
    {home.inProgress.length ? <section><div className="kicker">Teaching now</div><h2 className="display mt-1 text-2xl font-bold">In Progress</h2><div className="mt-3 grid gap-3 lg:grid-cols-2">{home.inProgress.map((item) => <ClassRow key={item.id} item={item} />)}</div></section> : null}
    <section><div className="flex items-end justify-between gap-3"><div><div className="kicker">Instructor workspace</div><h2 className="display mt-1 text-2xl font-bold">Upcoming Training Events</h2></div><Link href="/classes" className="text-sm font-semibold text-fire underline">View all my events</Link></div>{home.upcoming.length ? <div className="mt-3 grid gap-3 lg:grid-cols-2">{home.upcoming.map((item) => <ClassRow key={item.id} item={item} />)}</div> : <p className="mt-3 text-sm text-navy-500">No upcoming Training Events.</p>}</section>
    {home.recentlyCompleted.length ? <section><div className="kicker">Records</div><h2 className="display mt-1 text-2xl font-bold">Recently Completed</h2><div className="mt-3 grid gap-3 lg:grid-cols-2">{home.recentlyCompleted.map((item) => <ClassRow key={item.id} item={item} />)}</div></section> : null}
  </div>;
}

function EvaluatorCoverage({ coverage }: { coverage?: NonNullable<Dashboard["evaluatorCoverage"]> }) {
  if (!coverage) return null;
  const needsAttention = coverage.approvedEvaluatorCount <= 1 || coverage.pendingCount > 0 || coverage.escalatedCount > 0;
  return <Card className="p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="kicker">Evaluation flow</div>
        <h2 className="display mt-1 text-xl font-bold">Evaluator Coverage</h2>
        <p className="mt-1 text-sm text-navy-600">{coverage.approvedEvaluatorCount} active evaluator{coverage.approvedEvaluatorCount === 1 ? "" : "s"} · {coverage.pendingCount} awaiting evaluator · {coverage.escalatedCount} past the {coverage.escalationHours}h response target</p>
        {coverage.oldestPendingAt ? <p className="mt-1 text-xs text-navy-500">Oldest pending: {relativeTime(coverage.oldestPendingAt)}</p> : null}
        {needsAttention ? <p className="mt-2 text-sm font-semibold text-amber-800">{coverage.approvedEvaluatorCount <= 1 ? "Coverage depends on one or fewer evaluators. " : ""}{coverage.escalatedCount ? "Evaluation backlog has passed the response target." : coverage.pendingCount ? "Review the pending evaluation queue." : ""}</p> : <p className="mt-2 text-sm text-navy-500">No evaluator backlog is currently recorded.</p>}
      </div>
      <Link href="/evaluators" className="text-sm font-semibold text-fire underline">Manage evaluators →</Link>
    </div>
  </Card>;
}

function PeopleToFollowUp({ rows }: { rows: NonNullable<Dashboard["memberProgress"]> }) {
  const people = rows
    .filter((row) => row.overdue > 0 || row.stalledDays >= 30 || row.status === "Needs Attention" || row.evaluationEscalated)
    .sort((a, b) => {
      return b.overdue - a.overdue || b.stalledDays - a.stalledDays;
    })
    .slice(0, 6);

  return <Card className="p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div className="kicker">MEMBERS NEEDING ACTION</div>
        <h2 className="display mt-1 text-2xl font-bold">Who needs follow-up</h2>
        <p className="mt-1 text-sm text-navy-500">Members with overdue work, stalled progress, or evaluations past the response target.</p>
      </div>
      <Link href="/members" className="text-sm font-semibold text-fire underline">Open Members →</Link>
    </div>

    {people.length === 0 ? (
      <div className="mt-4 rounded-md border border-green-200 bg-green-50 p-4 text-sm text-green-900">No members currently need individual follow-up.</div>
    ) : (
      <ul className="mt-4 divide-y divide-navy-100 rounded-md border border-navy-200 bg-white px-4">
        {people.map((row) => {
          const needsFollowUp = row.overdue > 0 || row.stalledDays >= 30 || row.status === "Needs Attention" || row.evaluationEscalated;
          return (
          <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
            <div>
              <Link href={row.href} className="font-semibold text-navy-950 hover:text-fire hover:underline">{row.name}</Link>
              {needsFollowUp ? <div className="mt-2 text-sm font-medium text-navy-700">{followUpSummary(row).count} item{followUpSummary(row).count === 1 ? "" : "s"} need attention</div> : null}
              {needsFollowUp ? <div className="mt-1 text-xs text-navy-600">{followUpSummary(row).detail}</div> : null}
            </div>
            <Link href={needsFollowUp ? row.nextActionHref : memberProgressPath(row.id, "activity")} className="inline-flex min-h-10 items-center rounded-md border border-navy-200 px-3 py-2 text-sm font-semibold text-fire hover:border-fire">{needsFollowUp ? row.nextActionLabel : "View activity"}</Link>
          </li>
          );
        })}
      </ul>
    )}
  </Card>;
}

function followUpSummary(row: NonNullable<Dashboard["memberProgress"]>[number]) {
  const details = [
    row.overdue > 0 ? `${row.overdue} overdue` : "",
    row.stalledDays >= 30 ? `stalled ${row.stalledDays} days` : "",
    row.evaluationEscalated ? "evaluation waiting past target" : "",
  ].filter(Boolean);
  return {
    count: Math.max(1, row.overdue + Number(row.stalledDays >= 30) + Number(row.evaluationEscalated)),
    detail: details.length ? details.join(" · ") : row.attentionReason,
  };
}

function MemberHome({ data }: { data: Dashboard }) {
  const work = data.work;
  const next = data.doThisNext;
  const [qualifications, setQualifications] = useState<MemberQualification[]>([]);
  const [credentials, setCredentials] = useState<MemberCredential[]>([]);
  const [qualificationsLoaded, setQualificationsLoaded] = useState(false);
  const [credentialsLoaded, setCredentialsLoaded] = useState(false);
  useEffect(() => {
    Promise.allSettled([
      api<{ roles: MemberQualification[] }>("app/qualifications"),
      api<{ credentials: MemberCredential[] }>("app/certifications"),
    ]).then(([qualificationResult, credentialResult]) => {
      if (qualificationResult.status === "fulfilled") setQualifications(qualificationResult.value.roles);
      if (credentialResult.status === "fulfilled") setCredentials(credentialResult.value.credentials);
      setQualificationsLoaded(true);
      setCredentialsLoaded(true);
    });
  }, []);
  return (
    <div className="space-y-5">
      {next ? <Card className="border-fire/30 p-5">
        <div className="kicker">DO NEXT</div>
        <h2 className="display mt-1 text-2xl font-bold">{next.title}</h2>
        <p className="mt-2 text-sm font-semibold text-navy-700">{next.detail}</p>
        <div className="mt-4 max-w-md"><ProgressBar value={next.percent} /></div>
        <p className="mt-1 text-xs text-navy-500">{next.percent}% approved{next.dueDate ? ` · Due ${new Date(next.dueDate).toLocaleDateString()}` : ""}</p>
        <Link href={next.href} className="mt-4 inline-flex min-h-11 items-center rounded-md bg-fire px-5 py-2 text-sm font-semibold text-white">Continue →</Link>
      </Card> : <Card className="p-5"><div className="kicker">DO NEXT</div><h2 className="display mt-1 text-2xl font-bold">You&apos;re caught up</h2><p className="mt-2 text-sm text-navy-500">Nothing needs your action right now.</p></Card>}
      <Link href="/capture" className="flex min-h-12 items-center justify-between rounded-lg border border-navy-200 bg-white px-5 py-3 font-semibold text-fire hover:border-fire">+ Quick Add <span aria-hidden="true">→</span></Link>
      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/my-task-books" className="block rounded-lg border border-navy-200 bg-white p-5 hover:border-fire focus-visible:outline focus-visible:outline-2 focus-visible:outline-fire">
          <div className="kicker">MY TRAINING</div>
          <h2 className="display mt-1 text-xl font-bold">My Task Books</h2>
          <p className="mt-2 text-sm text-navy-600">View required skills, submit evidence and check your progress.</p>
          <span className="mt-4 inline-block text-sm font-bold text-fire">Open Task Books →</span>
        </Link>
        <Link href="/my-assignments" className="block rounded-lg border border-navy-200 bg-white p-5 hover:border-fire focus-visible:outline focus-visible:outline-2 focus-visible:outline-fire">
          <div className="kicker">WORK TO COMPLETE</div>
          <h2 className="display mt-1 text-xl font-bold">My Assignments</h2>
          <p className="mt-2 text-sm text-navy-600">Find assigned training tasks and what is due next.</p>
          <span className="mt-4 inline-block text-sm font-bold text-fire">Open Assignments →</span>
        </Link>
      </div>
      <Card className="p-5">
        <h2 className="display text-xl font-bold">Waiting for Evaluation</h2>
        {(work?.waiting ?? []).length ? <ul className="mt-2 divide-y divide-navy-100">{work?.waiting.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><Link href={item.href} className="font-semibold text-navy-900 hover:text-fire">{item.title}</Link><p className="text-sm text-navy-500">Submitted · waiting for evaluator</p></div><span className="text-sm text-navy-600">{item.percent}%</span></li>)}</ul> : <p className="mt-2 text-sm text-navy-500">Nothing is waiting on an evaluator.</p>}
      </Card>
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="display text-xl font-bold">Other Active Training</h2><Link href="/my-task-books" className="text-sm font-semibold text-fire underline">View all training →</Link></div>
        {[...(work?.needsAction ?? []), ...(work?.inProgress ?? [])].length ? <ul className="mt-2 divide-y divide-navy-100">{[...(work?.needsAction ?? []), ...(work?.inProgress ?? [])].slice(0, 4).map((item) => <li key={item.id}><Link href={item.href} className="flex min-h-12 flex-wrap items-center justify-between gap-3 py-3 hover:text-fire"><span><span className="block font-semibold">{item.title}</span><span className="text-sm text-navy-500">{item.detail}</span></span><span className="w-full max-w-28"><ProgressBar value={item.percent} /></span></Link></li>)}</ul> : <p className="mt-2 text-sm text-navy-500">No active Task Books or assignments.</p>}
        {(work?.completed ?? []).length ? <p className="mt-2 text-sm text-navy-500">{work?.completed.length} completed Task Book{work?.completed.length === 1 ? "" : "s"} · <Link href="/my-task-books" className="font-semibold text-fire underline">See completed work</Link></p> : null}
      </Card>
      <details className="rounded-lg border border-navy-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold text-navy-900">Qualifications and credentials</summary>
        <div className="mt-4 grid gap-5 lg:grid-cols-2">
        <Card className="p-5"><h2 className="display text-xl font-bold">MY QUALIFICATIONS</h2><p className="mt-1 text-sm text-navy-500">Evaluations provide evidence; your department records authorization.</p>{qualifications.length ? <ul className="mt-3 divide-y divide-navy-100">{qualifications.slice(0, 5).map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-2 py-3"><span className="font-semibold">{item.name}</span><span className="text-sm font-medium text-navy-700">{qualificationStatusLabel(item.status)}{item.authorization?.restriction ? ` · ${item.authorization.restriction}` : ""}</span></li>)}</ul> : <p className="mt-3 text-sm text-navy-500">{qualificationsLoaded ? "No department qualifications are recorded yet." : "Loading qualifications…"}</p>}</Card>
        <Card className="p-5"><div className="flex items-center justify-between gap-2"><h2 className="display text-xl font-bold">CREDENTIALS</h2><Link href="/settings" className="text-sm font-semibold text-fire underline">Manage →</Link></div>{credentials.length ? <ul className="mt-3 divide-y divide-navy-100">{credentials.slice(0, 5).map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-2 py-3"><span className="font-semibold">{item.credentialName}</span><span className={`text-sm ${!item.doesNotExpire && !item.expirationDate ? "font-semibold text-red-700" : "text-navy-600"}`}>{item.doesNotExpire ? "Does not expire" : item.expirationDate ? `Expires ${new Date(item.expirationDate).toLocaleDateString()}` : "Needs expiration date"}</span></li>)}</ul> : <p className="mt-3 text-sm text-navy-500">{credentialsLoaded ? "No credentials have been shared with the department." : "Loading credentials…"}</p>}</Card>
        </div>
      </details>
    </div>
  );
}

function qualificationStatusLabel(status: string) {
  return ({ APPROVED: "Approved", IN_TRAINING: "In Training", AWAITING_APPROVAL: "Awaiting Approval", RENEWAL_REQUIRED: "Renewal Required", RESTRICTED: "Restricted", NOT_STARTED: "Not Started" } as Record<string, string>)[status] ?? status.replaceAll("_", " ");
}

function MemberProgressTable({ rows }: { rows: NonNullable<Dashboard["memberProgress"]> }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "attention" | "evaluation" | "track" | "unassigned">("all");
  const normalized = query.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (normalized && !`${row.name} ${row.currentWork} ${row.nextRequirement || ""}`.toLowerCase().includes(normalized)) return false;
    if (filter === "attention") return row.status === "Needs Attention";
    if (filter === "evaluation") return row.status === "Awaiting Evaluation";
    if (filter === "track") return row.status === "On Track" && row.activeAssignments > 0;
    if (filter === "unassigned") return row.activeAssignments === 0;
    return true;
  });

  return (
    <Card className="mt-6 p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="kicker">Training Captain view</div>
          <h2 className="display mt-1 text-2xl font-bold">All Members</h2>
          <p className="mt-1 text-sm text-navy-500">See what everyone is working on, what needs attention, and the next useful action.</p>
        </div>
        <Link href="/members" className="text-sm font-semibold text-fire underline">Open Members</Link>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-[1fr_220px]">
        <Input
          aria-label="Search members or current work"
          placeholder="Search member, Task Book, Assignment, or next requirement"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Select aria-label="Filter member progress" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
          <option value="all">All members ({rows.length})</option>
          <option value="attention">Needs attention</option>
          <option value="evaluation">Awaiting evaluation</option>
          <option value="track">On track</option>
          <option value="unassigned">No active work</option>
        </Select>
      </div>

      {filtered.length === 0 ? (
        <p className="mt-4 text-sm text-navy-500">No members match this view.</p>
      ) : (
        <>
          <div className="mt-4 hidden md:block">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Working on</th>
                    <th>Progress</th>
                    <th>Needs attention</th>
                    <th>Next step</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={row.href} className="font-semibold text-navy-950 hover:text-fire hover:underline">{row.name}</Link>
                        <div className="mt-1"><Badge tone={operationalStatusTone(row.status)}>{row.activeAssignments === 0 ? "No Active Work" : row.status}</Badge></div>
                      </td>
                      <td className="max-w-sm">
                        <div className="font-medium text-navy-800">{row.currentWork}</div>
                        {row.nextRequirement ? <div className="mt-1 text-xs text-navy-500">Next incomplete: {row.nextRequirement}</div> : null}
                      </td>
                      <td>
                        {row.activeAssignments > 0 ? <ProgressBar value={row.percent} /> : <span className="text-sm text-navy-400">—</span>}
                        {row.activeAssignments > 0 ? <div className="mt-1 text-xs text-navy-500">{row.percent}% approved</div> : null}
                      </td>
                      <td>
                        <div className="text-sm font-semibold text-navy-800">{row.attentionReason}</div>
                        <div className="mt-1 text-xs text-navy-500">
                          {row.lastActivity ? relativeTime(row.lastActivity) : "No recorded activity"}
                          {row.dueDate ? ` · Due ${new Date(row.dueDate).toLocaleDateString()}` : ""}
                        </div>
                      </td>
                      <td>
                        <Link href={row.nextActionHref} className="inline-flex min-h-10 items-center rounded-md border border-navy-200 px-3 py-2 text-sm font-semibold text-fire hover:border-fire">
                          {row.nextActionLabel}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <ul className="mt-4 grid gap-3 md:hidden">
            {filtered.map((row) => (
              <li key={row.id} className="rounded-md border border-navy-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link href={row.href} className="font-semibold text-navy-950 hover:text-fire hover:underline">{row.name}</Link>
                  <Badge tone={operationalStatusTone(row.status)}>{row.activeAssignments === 0 ? "No Active Work" : row.status}</Badge>
                </div>
                <p className="mt-2 text-sm font-medium text-navy-700">{row.currentWork}</p>
                {row.activeAssignments > 0 ? <div className="mt-3"><ProgressBar value={row.percent} /></div> : null}
                {row.nextRequirement ? <p className="mt-2 text-xs text-navy-500">Next incomplete: {row.nextRequirement}</p> : null}
                <div className="mt-3 rounded-md bg-navy-50 p-3">
                  <div className="text-xs font-bold uppercase tracking-wide text-navy-500">Needs attention</div>
                  <div className="mt-1 text-sm font-semibold text-navy-800">{row.attentionReason}</div>
                  <div className="mt-1 text-xs text-navy-500">{row.lastActivity ? relativeTime(row.lastActivity) : "No recorded activity"}{row.dueDate ? ` · Due ${new Date(row.dueDate).toLocaleDateString()}` : ""}</div>
                </div>
                <Link href={row.nextActionHref} className="mt-3 inline-flex min-h-10 w-full items-center justify-center rounded-md border border-navy-200 px-3 py-2 text-sm font-semibold text-fire">
                  {row.nextActionLabel}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
