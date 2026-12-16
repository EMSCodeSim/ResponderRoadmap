"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { Badge, Button, Card, Field, Flash, Input, Modal, PageHeader, Select, TextArea } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { trainingSheetInputToIso, trainingSheetLocalInputValue } from "@/lib/training-sheet-local-time";
import { documentationInputBlockers, needsCorrectionNote, trainingSheetApprovalBlockers, type CloseoutDraft } from "@/lib/training-sheet-approval";
import { EMS_CE_CATEGORIES } from "@/lib/ems-ce-categories";
import { elapsedTrainingHours, trainingCeOptions, type TrainingCeComponent } from "@/lib/training-sheet-app-fields";
import { blsAtlasPreparationCsv, downloadBlsCsv } from "@/lib/bls-atlas-export";
import { ClassRegistrationControls } from "@/components/class-registration-controls";
import { TrainingRecordDeleteButton } from "@/components/training-library-actions";
import { isUnfinishedTrainingSheet } from "@/lib/unfinished-training-sheet";
import { CustomRosterField, type CustomRosterFieldDefinition } from "@/components/custom-roster-field";

type SkillResult = {
  requirementId: string;
  result: string;
  notes: string;
  numericScore: number | null;
  evaluatorName: string;
  evaluatedAt: string;
  updatedAt: string;
};

type Student = {
  id: string;
  name: string;
  rank: string | null;
  email: string;
  isGuest: boolean;
  membershipId: string | null;
  organization: string | null;
  attendance: string;
  writtenScore: number | null;
  ccfScore: number | null;
  customValues: Record<string, string | number | boolean | null>;
  finalResult: string;
  notes: string;
  completedAt: string | null;
  results: SkillResult[];
};

type LinkedAssignment = { id: string; memberId: string; taskBookTitle: string; status: string; progress: number; pendingApproval: number; };
type TaskBookChoice = { id: string; title: string; status: string; templateKind?: string };

type Skill = {
  id: string;
  title: string;
  description: string;
  instructions: string;
  required: boolean;
  evaluationSteps: unknown[];
  criticalFailures: unknown[];
};

type CustomField = CustomRosterFieldDefinition;
type ClassDetail = {
  ceCredits: Array<{ category: string; hours: number }>;
  gradingConfig: { writtenTestEnabled?: boolean; writtenTestPassPercent?: number | null; ccfEnabled?: boolean; ccfPassPercent?: number | null; rmsEntryCategories?: string[] };
  templateName?: string;
  templateRevision?: number | null;
  departmentRequiredFields?: string[];
  customFields: CustomField[];
  id: string;
  title: string;
  classType: string;
  trainingCategory: string;
  creditHours: number;
  startsAt: string;
  endsAt: string | null;
  location: string;
  station?: string;
  shift?: string;
  requiredFields?: string[];
  status: string;
  rmsStatus: string;
  instructorApprovedAt: string | null;
  rmsReference: string | null;
  rmsEntryNote: string;
  rmsEnteredAt: string | null;
  notes: string;
  registrationToken: string | null;
  registrationEnabled: boolean;
  checklistTitle: string;
  checklistVersion: string;
  proctors: Array<{ userId: string; name: string }>;
  sections: Array<{ id: string; title: string; description: string; skills: Skill[] }>;
  roster: Student[];
};

const resultLabels: Record<string, string> = {
  NOT_EVALUATED: "Not evaluated",
  PASS: "Pass",
  NEEDS_REMEDIATION: "Needs remediation",
  FAIL: "Fail",
  NOT_APPLICABLE: "N/A",
};

function tone(value: string) {
  if (value === "PASS") return "current" as const;
  if (value === "FAIL") return "danger" as const;
  if (value === "NEEDS_REMEDIATION" || value === "REMEDIATION") return "warn" as const;
  return "neutral" as const;
}

function score(value: number | null) {
  return value == null ? "—" : `${value}%`;
}

function SectionReport({ title, sections, roster }: { title: string; sections: ClassDetail["sections"]; roster: Student[] }) {
  return (
    <section className="print-page hidden print:block">
      <h1 className="text-2xl font-bold">{title}</h1>
      {sections.length === 0 ? <p className="mt-4 text-sm">No checklist sections matched this report page.</p> : null}
      {sections.map((section) => (
        <div key={section.id} className="mt-5 break-inside-avoid">
          <h2 className="border-b pb-1 text-lg font-semibold">{section.title}</h2>
          <table className="mt-2 w-full border-collapse text-xs">
            <thead><tr><th className="border p-1 text-left">Student</th>{section.skills.map((skill) => <th key={skill.id} className="border p-1 text-left">{skill.title}</th>)}</tr></thead>
            <tbody>{roster.map((student) => <tr key={student.id}><td className="border p-1 font-semibold">{student.name}</td>{section.skills.map((skill) => {
              const result = student.results.find((item) => item.requirementId === skill.id);
              return <td key={skill.id} className="border p-1">{resultLabels[result?.result || "NOT_EVALUATED"]}{result?.numericScore != null ? ` · ${Math.round(result.numericScore)}%` : ""}{result?.notes ? ` — ${result.notes}` : ""}</td>;
            })}</tr>)}</tbody>
          </table>
        </div>
      ))}
    </section>
  );
}

type TrainingFormFields = { station: string; shift: string; apparatus: string; method: string; evaluation: string; dayNight: string; objectives: string; instructors: string; resources: string; isoStandards: string; narrative: string };
const blankTrainingForm: TrainingFormFields = { station: "", shift: "", apparatus: "", method: "", evaluation: "", dayNight: "", objectives: "", instructors: "", resources: "", isoStandards: "", narrative: "" };
const trainingFormStart = "[TRAINING SHEET DETAILS]";
const trainingFormEnd = "[END TRAINING SHEET DETAILS]";
function parseTrainingForm(notes: string): { fields: TrainingFormFields; legacy: string; structured?: boolean } {
  const start = notes.indexOf(trainingFormStart);
  const end = notes.indexOf(trainingFormEnd, start + trainingFormStart.length);
  if (start < 0 || end < 0) return { fields: { ...blankTrainingForm, narrative: notes }, legacy: "" };
  try {
    const parsed: unknown = JSON.parse(notes.slice(start + trainingFormStart.length, end).trim());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid fields");
    const values = parsed as Record<string, unknown>;
    const fields = { ...blankTrainingForm };
    for (const key of Object.keys(fields) as Array<keyof TrainingFormFields>) {
      if (typeof values[key] === "string") fields[key] = values[key] as string;
    }
    return { fields, structured: true, legacy: [notes.slice(0, start), notes.slice(end + trainingFormEnd.length)].filter(Boolean).join("\n").trim() };
  } catch {
    return { fields: { ...blankTrainingForm, narrative: notes }, legacy: "" };
  }
}
function serializeTrainingForm(fields: TrainingFormFields, legacy: string) {
  return [legacy.trim(), trainingFormStart, JSON.stringify(fields, null, 2), trainingFormEnd].filter(Boolean).join("\n");
}

type CloseoutTemplate = { id: string; name: string; trainingCategory: string; requiredFields: string[]; ceCredits: Array<{ category: string; hours: number }> };

export default function ClassDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<ClassDetail | null>(null);
  const [studentId, setStudentId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [correction, setCorrection] = useState<{ skill: Skill; result: string } | null>(null);
  const [correctionNotes, setCorrectionNotes] = useState("");
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [skillScores, setSkillScores] = useState<Record<string, string>>({});
  const [closeOpen, setCloseOpen] = useState(false);
  const [docStart, setDocStart] = useState("");
  const [docEnd, setDocEnd] = useState("");
  const [documentationError, setDocumentationError] = useState<string | null>(null);
  const [closeoutProctor, setCloseoutProctor] = useState("");
  const [availableProctors, setAvailableProctors] = useState<Array<{ userId: string; name: string }>>([]);
  const [trainingForm, setTrainingForm] = useState<TrainingFormFields>({ ...blankTrainingForm });
  const [legacyTrainingNotes, setLegacyTrainingNotes] = useState("");
  const [legacyStructured, setLegacyStructured] = useState(false);
  const [closeoutTemplates, setCloseoutTemplates] = useState<CloseoutTemplate[]>([]);
  const [closeoutTemplateId, setCloseoutTemplateId] = useState("");
  const [closeoutCeSets, setCloseoutCeSets] = useState<ReturnType<typeof trainingCeOptions>>([]);
  const [closeoutCeSetId, setCloseoutCeSetId] = useState("");
  const [closeoutOptionsError, setCloseoutOptionsError] = useState(false);
  const [docCeCredits, setDocCeCredits] = useState<Record<string, number>>({});
  const [availableMembers, setAvailableMembers] = useState<Array<{ id: string; name: string; rank: string | null }>>([]);
  const [addMemberIds, setAddMemberIds] = useState<string[]>([]);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestOrganization, setGuestOrganization] = useState("");
  const [guestCustomValues, setGuestCustomValues] = useState<Record<string, string | number | boolean | null>>({});
  const [rosterMessage, setRosterMessage] = useState("");
  const [rmsOpen, setRmsOpen] = useState(false);
  const [rmsReference, setRmsReference] = useState("");
  const [rmsNote, setRmsNote] = useState("");
  const [groupSelection, setGroupSelection] = useState<string[]>([]);
  const [groupMessage, setGroupMessage] = useState("");
  const [groupSkillMessage, setGroupSkillMessage] = useState("");
  const [groupSkillId, setGroupSkillId] = useState("");
  const [groupDrafts, setGroupDrafts] = useState<Record<string, { result: "PASS" | "FAIL" | ""; notes: string }>>({});
  const [canAssignBooks, setCanAssignBooks] = useState(false);
  const [books, setBooks] = useState<TaskBookChoice[]>([]);
  const [linkedAssignments, setLinkedAssignments] = useState<LinkedAssignment[]>([]);
  const [assignBookId, setAssignBookId] = useState("");
  const [assignMemberIds, setAssignMemberIds] = useState<string[]>([]);
  const [assignMessage, setAssignMessage] = useState("");

  const selectedCloseoutTemplate = closeoutTemplates.find((template) => template.id === closeoutTemplateId);
  const documentationCategory = selectedCloseoutTemplate?.trainingCategory ?? detail?.trainingCategory;
  const documentationSheet = detail && selectedCloseoutTemplate ? {
    ...detail,
    trainingCategory: selectedCloseoutTemplate.trainingCategory,
    requiredFields: [...new Set([...(detail.departmentRequiredFields ?? detail.requiredFields ?? []), ...(selectedCloseoutTemplate.requiredFields ?? [])])],
  } : detail;
  const selectedCeSet = closeoutCeSets.find((item) => item.id === closeoutCeSetId);
  const closeoutCategories = [...new Set([
    ...Object.keys(docCeCredits),
    ...(selectedCeSet?.categories ?? selectedCloseoutTemplate?.ceCredits?.map(({ category }) => category)
      ?? (documentationCategory === "EMS" ? Object.keys(EMS_CE_CATEGORIES) : [])),
  ])];
  const computedHours = elapsedTrainingHours(docStart, docEnd);
  const documentationDraft: CloseoutDraft = {
    start: docStart, end: docEnd, location: trainingForm.station,
    station: trainingForm.station, shift: trainingForm.shift, hours: computedHours == null ? "" : String(computedHours),
    notes: [legacyTrainingNotes, trainingForm.objectives, trainingForm.narrative].join(" "),
    ceHours: Object.values(docCeCredits),
  };
  const groupCorrectionCount = Object.values(groupDrafts).filter((item) => needsCorrectionNote(item.result, item.notes)).length;

  async function load() {
    const row = await api<ClassDetail>(`classes/${params.id}`);
    setDetail(row);
    setStudentId((current) => current && row.roster.some((item) => item.id === current) ? current : row.roster[0]?.id || "");
  }

  useEffect(() => { load().catch((err) => setError(err instanceof Error ? err.message : "Unable to load class.")); }, [params.id]);
  useEffect(() => { api<{ role: string }>("auth/me").then((session) => setCanAssignBooks(["TRAINING_OFFICER", "DEPARTMENT_ADMINISTRATOR"].includes(session.role))).catch(() => {}); }, []);
  useEffect(() => { api<LinkedAssignment[]>("assignments").then(setLinkedAssignments).catch(() => {}); }, []);
  useEffect(() => { api<TaskBookChoice[]>("task-books").then((items) => setBooks(items.filter((item) => item.status === "ACTIVE" && item.templateKind !== "TRAINING_TASK"))).catch(() => {}); }, []);
  useEffect(() => { api<{ members: Array<{ id: string; name: string; rank: string | null }>; proctors: Array<{ userId: string; name: string }> }>("classes/setup").then((value) => { setAvailableMembers(value.members); setAvailableProctors(value.proctors ?? []); }).catch(() => {}); }, []);

  function exportBlsAtlas(kind: "roster" | "review") {
    if (!detail || detail.classType !== "CPR") return;
    const files = blsAtlasPreparationCsv(detail);
    if (kind === "roster" && !files.eligibleCount) {
      setError("No students are eligible for Atlas roster preparation. Confirm attendance, all required BLS skills, final PASS, and student email.");
      return;
    }
    downloadBlsCsv(`bls-${detail.id}-atlas-${kind}.csv`, files[kind]);
  }

  const student = detail?.roster.find((item) => item.id === studentId) || null;
  const results = useMemo(() => new Map(student?.results.map((item) => [item.requirementId, item]) || []), [student]);

  async function record(skill: Skill, result: string, notes = "") {
    if (!student || !detail) return;
    if (needsCorrectionNote(result, notes)) {
      const prior = results.get(skill.id);
      setError(null);
      setCorrectionError(null);
      setCorrection({ skill, result });
      setCorrectionNotes(prior?.result === result ? prior.notes : "");
      return;
    }
    setBusy(true);
    setError(null);
    setCorrectionError(null);
    try {
      const updated = await api<ClassDetail>(`classes/${detail.id}/roster/${student.id}/skills/${skill.id}`, {
        method: "POST",
        body: JSON.stringify({
          result,
          notes: notes.trim(),
          numericScore: (skillScores[skill.id] ?? "").trim() === "" ? null : Number(skillScores[skill.id]),
        }),
      });
      setDetail(updated);
      setCorrection(null);
      setCorrectionNotes("");
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "Unable to record result.";
      if (correction) setCorrectionError(message); else setError(message);
    } finally {
      setBusy(false);
    }
  }

  async function submitGroupResults() {
    if (!detail || busy || detail.status === "COMPLETE" || !groupSkillId) return;
    const staged = Object.entries(groupDrafts)
      .filter(([, value]) => value.result)
      .map(([enrollmentId, value]) => ({
        enrollmentId,
        result: value.result,
        notes: value.notes.trim(),
        expectedUpdatedAt: detail.roster
          .find((member) => member.id === enrollmentId)
          ?.results.find((entry) => entry.requirementId === groupSkillId)?.updatedAt ?? null,
      }));
    if (!staged.length) {
      setGroupSkillMessage("Select an individual Pass or Fail result for at least one present student.");
      return;
    }
    if (staged.some((item) => needsCorrectionNote(item.result, item.notes))) return;
    setBusy(true);
    setError(null);
    try {
      setGroupSkillMessage("");
      setDetail(await api<ClassDetail>(`classes/${detail.id}/skills/batch`, {
        method: "POST", body: JSON.stringify({ requirementId: groupSkillId, results: staged }),
      }));
      setGroupDrafts({});
      setGroupSkillMessage(`${staged.length} individual result(s) saved together. Instructor approval and RMS entry remain separate.`);
    } catch (err) {
      setGroupSkillMessage(err instanceof Error ? err.message : "Unable to record this skill result.");
    } finally { setBusy(false); }
  }

  async function updateStudent(input: Partial<Pick<Student, "attendance" | "writtenScore" | "ccfScore" | "notes" | "customValues">>) {
    if (!student || !detail) return;
    setBusy(true);
    try {
      setDetail(await api<ClassDetail>(`classes/${detail.id}/roster/${student.id}`, { method: "POST", body: JSON.stringify(input) }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update student.");
    } finally { setBusy(false); }
  }

  async function assignBookToRoster() {
    if (!detail || busy || !assignBookId || !assignMemberIds.length) return;
    if (!window.confirm(`Assign this Task Book to ${assignMemberIds.length} selected department members? Existing assignments will be skipped. Completion still requires separate individual evidence and approval.`)) return;
    setBusy(true); setError(null); setAssignMessage("");
    try {
      const result = await api<{ created: number; skipped: number }>(`classes/${detail.id}/assign-task-book`, {
        method: "POST", body: JSON.stringify({ templateId: assignBookId, membershipIds: assignMemberIds }),
      });
      setAssignMessage(`Assigned to ${result.created} members; ${result.skipped} already had this Task Book. Class evaluations remain separate until linked and approved.`);
      setAssignMemberIds([]);
      api<LinkedAssignment[]>("assignments").then(setLinkedAssignments).catch(() => {});
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to assign Task Book."); }
    finally { setBusy(false); }
  }


  async function addDepartmentRosterMembers() {
    if (!detail || !addMemberIds.length) return;
    setBusy(true); setError(null); setRosterMessage("");
    try {
      const result = await api<{ added: number; alreadyEnrolled: number }>(`classes/${detail.id}/roster/import`, { method: "POST", body: JSON.stringify({ membershipIds: addMemberIds }) });
      setAddMemberIds([]);
      await load();
      setRosterMessage(`${result.added} department member(s) added${result.alreadyEnrolled ? `; ${result.alreadyEnrolled} already enrolled` : ""}.`);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to add department members."); }
    finally { setBusy(false); }
  }

  async function addManualStudent() {
    if (!detail) return;
    setBusy(true); setError(null); setRosterMessage("");
    try {
      await api(`classes/${detail.id}/roster/manual`, { method: "POST", body: JSON.stringify({ name: guestName, email: guestEmail, organization: guestOrganization, customValues: guestCustomValues }) });
      setGuestName(""); setGuestEmail(""); setGuestOrganization("");
      setGuestCustomValues({});
      await load();
      setRosterMessage("Student added to the class roster.");
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to add this student."); }
    finally { setBusy(false); }
  }

  async function markAttendance(ids: string[], attendance: "PRESENT" | "ABSENT") {
    if (!detail || busy || !ids.length || detail.status === "COMPLETE") return;
    const targets = detail.roster.filter((member) => ids.includes(member.id) && member.attendance !== attendance);
    if (!targets.length) return;
    setBusy(true); setError(null); setGroupMessage("");
    let completed = 0;
    try {
      for (const member of targets) {
        await api(`classes/${detail.id}/roster/${member.id}`, { method: "POST", body: JSON.stringify({ attendance }) });
        completed++;
      }
      setGroupSelection([]);
      setGroupMessage(`${completed} members marked ${attendance.toLowerCase()}. Skills remain unchanged.`);
    } catch (err) {
      setError(`Saved ${completed} of ${targets.length}. ${err instanceof Error ? err.message : "Retry remaining members."}`);
    } finally {
      try { await load(); } catch { setError("Unable to refresh attendance."); }
      setBusy(false);
    }
  }

  async function updateStatus(status: string) {
    if (!detail) return;
    setBusy(true);
    try {
      setDetail(await api<ClassDetail>(`classes/${detail.id}/status`, { method: "POST", body: JSON.stringify({ status }) }));
      if (status === "COMPLETE") setCloseOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Only a training officer can change class status.");
    } finally { setBusy(false); }
  }

  function dateTimeLocal(value: string | null) {
    if (!value) return "";
    return trainingSheetLocalInputValue(new Date(value));
  }

  function openDocumentation() {
    if (!detail) return;
    setDocStart(dateTimeLocal(detail.startsAt));
    setDocEnd(dateTimeLocal(detail.endsAt));
    const parsed = parseTrainingForm(detail.notes);
    setTrainingForm({ ...parsed.fields, station: detail.station || parsed.fields.station || detail.location, shift: detail.shift || parsed.fields.shift });
    setLegacyTrainingNotes(parsed.legacy);
    setLegacyStructured(Boolean(parsed.structured));
    setDocumentationError(null);
    setError(null);
    setCloseoutProctor("");
    setCloseoutTemplateId("");
    setCloseoutCeSetId("");
    setCloseoutOptionsError(false);
    void Promise.allSettled([
      api<CloseoutTemplate[]>("training-sheet-templates").then(setCloseoutTemplates),
      api<TrainingCeComponent[]>("training-sheet-components").then((items) => setCloseoutCeSets(trainingCeOptions(items))),
    ]).then((results) => setCloseoutOptionsError(results.some((result) => result.status === "rejected")));
    setDocCeCredits(Object.fromEntries((detail.ceCredits || []).map((item) => [item.category, item.hours])));
    setCloseOpen(true);
  }

  async function assignCloseoutProctor() {
    if (!detail || busy || !closeoutProctor) return;
    setBusy(true);
    setDocumentationError(null);
    try {
      setDetail(await api<ClassDetail>(`classes/${detail.id}/proctors`, {
        method: "POST",
        body: JSON.stringify({ proctorUserId: closeoutProctor }),
      }));
      setCloseoutProctor("");
    } catch (err) {
      setDocumentationError(err instanceof Error ? err.message : "Unable to assign the instructor or proctor.");
    } finally { setBusy(false); }
  }

  async function saveDocumentation(approve = false) {
    if (!detail || !documentationSheet || busy) return;
    const blockers = approve
      ? trainingSheetApprovalBlockers(documentationSheet, documentationDraft)
      : documentationInputBlockers(documentationDraft);
    const startsAt = trainingSheetInputToIso(docStart);
    if (blockers.length || !startsAt) return;
    setBusy(true);
    setDocumentationError(null);
    setError(null);
    try {
      const saved = await api<ClassDetail>(`classes/${detail.id}/documentation`, {
        method: "PATCH",
        body: JSON.stringify({
          startsAt,
          endsAt: trainingSheetInputToIso(docEnd),
          notes: legacyStructured ? serializeTrainingForm(trainingForm, legacyTrainingNotes) : trainingForm.narrative.trim(),
          location: trainingForm.station,
          station: trainingForm.station,
          shift: trainingForm.shift,
          creditHours: computedHours ?? undefined,
          trainingCategory: documentationCategory,
          trainingSheetTemplateId: closeoutTemplateId || undefined,
          ceCredits: Object.entries(docCeCredits).filter(([, hours]) => hours > 0).map(([category, hours]) => ({ category, hours })),
        }),
      });
      setDetail(saved);
      if (approve) setDetail(await api<ClassDetail>(`classes/${saved.id}/approve`, { method: "POST", body: "{}" }));
      setCloseOpen(false);
    } catch (err) {
      setDocumentationError(err instanceof Error ? err.message : "Unable to save training documentation.");
    } finally { setBusy(false); }
  }

  async function approveExisting() {
    if (!detail || busy || trainingSheetApprovalBlockers(detail).length) return;
    setBusy(true);
    setError(null);
    try {
      setDetail(await api<ClassDetail>(`classes/${detail.id}/approve`, { method: "POST", body: "{}" }));
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to approve this Training Sheet."); }
    finally { setBusy(false); }
  }

  async function confirmRmsEntry() {
    if (!detail || busy || detail.rmsStatus !== "AWAITING_ENTRY") return;
    setBusy(true);
    setError(null);
    try {
      setDetail(await api<ClassDetail>(`classes/${detail.id}/rms-entered`, {
        method: "POST", body: JSON.stringify({ reference: rmsReference.trim(), note: rmsNote.trim() }),
      }));
      setRmsOpen(false);
    } catch (err) { setError(err instanceof Error ? err.message : "Unable to record RMS entry."); }
    finally { setBusy(false); }
  }

  if (!detail) return <p className="text-navy-500">{error || "Loading class…"}</p>;
  const adultSections = detail.sections.filter((section) => !/(infant|child|pediatric)/i.test(section.title));
  const pediatricSections = detail.sections.filter((section) => /(infant|child|pediatric)/i.test(section.title));
  const hasGradingConfig = Object.keys(detail.gradingConfig || {}).length > 0;
  const showWrittenScore = hasGradingConfig ? detail.gradingConfig.writtenTestEnabled === true : true;
  const showCcfScore = hasGradingConfig ? detail.gradingConfig.ccfEnabled === true : true;
  const pendingAttendance = detail.roster.filter((member) => member.attendance === "REGISTERED").length;
  const requiredSkills = detail.sections.flatMap((section) => section.skills).filter((skill) => skill.required);
  const pendingEvaluations = detail.roster.filter((member) => member.attendance === "PRESENT").reduce((count, member) =>
    count + requiredSkills.filter((skill) => !member.results.some((result) => result.requirementId === skill.id && result.result !== "NOT_EVALUATED")).length, 0);
  const draftApprovalBlockers = closeOpen && documentationSheet ? trainingSheetApprovalBlockers(documentationSheet, documentationDraft) : [];
  const draftSaveBlockers = closeOpen ? documentationInputBlockers(documentationDraft) : [];
  const savedApprovalBlockers = detail.status === "COMPLETE" && detail.rmsStatus === "NOT_READY" ? trainingSheetApprovalBlockers(detail) : [];
  const nextAction = detail.rmsStatus === "RMS_ENTERED" ? "done" : detail.rmsStatus === "AWAITING_ENTRY" ? "rms" :
    detail.status === "DRAFT" ? "start" : pendingAttendance > 0 ? "attendance" : pendingEvaluations > 0 ? "skills" :
    detail.status === "COMPLETE" ? "approve" : "documentation";


  return (
    <div>
      <div className="no-print mb-3"><Link href="/classes" className="text-sm font-semibold text-fire">← Classes & rosters</Link></div>
      <PageHeader
        kicker={`${detail.classType.replaceAll("_", " ")} · ${detail.checklistVersion ? `${detail.checklistTitle} v${detail.checklistVersion}` : detail.checklistTitle}`}
        title={detail.title}
        description={`${formatDate(detail.startsAt)}${detail.location ? ` · ${detail.location}` : ""} · Proctors: ${detail.proctors.map((item) => item.name).join(", ")}`}
        actions={<>{canAssignBooks && isUnfinishedTrainingSheet(detail) ? <TrainingRecordDeleteButton id={detail.id} title={detail.title} type="TRAINING_SHEET" detail="Remove this unfinished sheet from the department training library." onRemoved={() => router.push("/classes")} /> : null}<Link href={`/smart-import?classId=${encodeURIComponent(detail.id)}`}><Button variant="secondary">Import roster</Button></Link><Link href={`/reports/class-training-sheet/${detail.id}`}><Button variant="secondary">Training sheet / RMS export</Button></Link><Button variant="secondary" onClick={() => window.print()}>Print results</Button>{detail.classType === "CPR" ? <><Button variant="secondary" onClick={() => exportBlsAtlas("roster")}>Atlas roster prep CSV</Button><Button variant="secondary" onClick={() => exportBlsAtlas("review")}>BLS eligibility report CSV</Button></> : null}{detail.status === "DRAFT" ? <Button onClick={() => updateStatus("ACTIVE")} disabled={busy}>Start training</Button> : null}{["DRAFT", "ACTIVE"].includes(detail.status) ? <Button variant="success" onClick={openDocumentation} disabled={busy}>Finish Documentation</Button> : null}{detail.status === "COMPLETE" && detail.rmsStatus === "NOT_READY" ? <Button variant="success" onClick={approveExisting} disabled={busy || savedApprovalBlockers.length > 0} aria-describedby={savedApprovalBlockers.length ? "saved-approval-blockers" : undefined}>Approve Training Sheet</Button> : null}{detail.rmsStatus === "AWAITING_ENTRY" ? <Button variant="success" onClick={() => { setRmsReference(detail.rmsReference || ""); setRmsNote(detail.rmsEntryNote || ""); setRmsOpen(true); }} disabled={busy}>Mark Entered into RMS</Button> : null}</>}
      />
      <Flash message={error} tone="danger" />
      {(detail.ceCredits?.length || hasGradingConfig) ? <Card className="no-print mb-4 p-4"><h2 className="font-bold">Template requirements{detail.templateName ? ` · ${detail.templateName} v${detail.templateRevision || 1}` : ""}</h2>{detail.ceCredits?.length ? <p className="mt-1 text-sm text-navy-700"><strong>Training credit allocation:</strong> {detail.ceCredits.map((item) => `${item.hours} hr ${item.category}`).join(" · ")}</p> : null}{hasGradingConfig ? <p className="mt-1 text-sm text-navy-700"><strong>Required grades:</strong> {[showWrittenScore ? `Written test${detail.gradingConfig.writtenTestPassPercent != null ? ` ≥${detail.gradingConfig.writtenTestPassPercent}%` : ""}` : "", showCcfScore ? `CCF${detail.gradingConfig.ccfPassPercent != null ? ` ≥${detail.gradingConfig.ccfPassPercent}%` : ""}` : ""].filter(Boolean).join(" · ") || "Custom student grading only"}</p> : null}{detail.gradingConfig.rmsEntryCategories?.length ? <p className="mt-1 text-sm text-navy-700"><strong>RMS entry categories:</strong> {detail.gradingConfig.rmsEntryCategories.join(" · ")}</p> : null}</Card> : null}
      {detail.classType === "CPR" ? (
        <div className="no-print mb-4 rounded-lg border border-navy-200 bg-white p-4 text-sm text-navy-700">
          <strong>BLS Atlas reporting:</strong> The roster-preparation CSV includes only present students
          with an email, a final PASS, and passing results for every required published skill.
          Download the eligibility report to review excluded students and remediation.
          <strong> This CSV now matches the five column names and order in your uploaded Atlas template.</strong>
          Atlas acceptance of CSV files has not been verified; if Atlas requires Excel (.xls),
          open this CSV in Excel and save it using the official Atlas workbook before uploading.
          Confirm course and student details with your Training Center.
        </div>
      ) : null}
      <section id="training-next-action" className="no-print mb-4 scroll-mt-24 rounded-xl border border-navy-200 bg-white p-4" aria-label="Next training action">
        <h2 className="text-lg font-bold text-navy-900">Next action</h2>
        <p className="mt-2 text-sm text-navy-600">{nextAction === "done" ? "Training approved and entered into RMS." : nextAction === "rms" ? "Enter the approved record in your department RMS, then confirm." : nextAction === "start" ? "Begin the training session." : nextAction === "attendance" ? `${pendingAttendance} members need attendance confirmed.` : nextAction === "skills" ? `${pendingEvaluations} required skill results need recording.` : nextAction === "approve" ? "Review and approve the saved training record." : "Enter the finish time, objectives, narrative and hours."}</p>
        <div className="mt-3">
          {nextAction === "start" ? <Button disabled={busy} onClick={() => updateStatus("ACTIVE")}>Start training</Button> : null}
          {["attendance", "skills"].includes(nextAction) ? <a href="#training-roster" className="inline-flex min-h-12 items-center rounded-md bg-navy-900 px-4 py-2 font-semibold text-white">Review attendance and skills →</a> : null}
          {nextAction === "documentation" ? <Button disabled={busy} onClick={openDocumentation}>Finish documentation</Button> : null}
          {nextAction === "approve" ? <Button disabled={busy || savedApprovalBlockers.length > 0} aria-describedby={savedApprovalBlockers.length ? "saved-approval-blockers" : undefined} onClick={approveExisting}>Approve training sheet</Button> : null}
          {nextAction === "rms" ? <Button disabled={busy} onClick={() => { setRmsReference(detail.rmsReference || ""); setRmsNote(detail.rmsEntryNote || ""); setRmsOpen(true); }}>Confirm RMS entry</Button> : null}
          {nextAction === "done" ? <Badge tone="current">Complete</Badge> : null}
        </div>
        {savedApprovalBlockers.length > 0 ? <aside id="saved-approval-blockers" className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">Approval is blocked</p><ul className="mt-1 list-disc pl-5">{savedApprovalBlockers.map((item) => <li key={item.code}>{item.message}</li>)}</ul>
        </aside> : null}
        <details className="mt-4 border-t border-navy-200 pt-3">
          <summary className="cursor-pointer text-sm font-semibold">Other actions — work in any order</summary>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <a href="#training-roster" className="inline-flex min-h-11 items-center text-sm font-semibold text-fire underline">Attendance and evaluations</a>
            {["DRAFT", "ACTIVE"].includes(detail.status) ? <Button variant="secondary" disabled={busy} onClick={openDocumentation}>Save documentation</Button> : null}
            <Link href={`/reports/class-training-sheet/${detail.id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-fire underline">RMS export</Link>
          </div>
          <p className="mt-2 text-xs text-navy-600">Complete tasks in any practical order. Final approval still checks required fields, attendance and evaluations; RMS confirmation stays separate.</p>
        </details>
      </section>
      <div id="training-roster" className="scroll-mt-24" />
      <ClassRegistrationControls classId={detail.id} token={detail.registrationToken} enabled={detail.registrationEnabled} status={detail.status} onChange={(updated) => setDetail(updated as ClassDetail)} />

      {["DRAFT", "ACTIVE"].includes(detail.status) ? <Card className="no-print mb-4 p-4">
        <details><summary className="cursor-pointer text-lg font-bold">Add students to roster</summary>
          <p className="mt-2 text-sm text-navy-600">Choose department members or manually add a student from another organization.</p>
          {rosterMessage ? <p className="mt-2 rounded-md bg-green-50 p-2 text-sm font-semibold text-green-900">{rosterMessage}</p> : null}
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            <div><h3 className="font-semibold">Department roster</h3><div className="mt-2 max-h-56 space-y-1 overflow-auto rounded-md border border-navy-200 p-2">{availableMembers.filter((member) => !detail.roster.some((student) => student.membershipId === member.id)).map((member) => <label key={member.id} className="flex min-h-10 items-center gap-2 rounded px-2 hover:bg-navy-50"><input type="checkbox" checked={addMemberIds.includes(member.id)} onChange={() => setAddMemberIds((current) => current.includes(member.id) ? current.filter((id) => id !== member.id) : [...current, member.id])} /><span>{member.name}{member.rank ? " · " + member.rank : ""}</span></label>)}</div><Button className="mt-3" variant="secondary" disabled={busy || !addMemberIds.length} onClick={() => void addDepartmentRosterMembers()}>Add selected members</Button></div>
            <div><h3 className="font-semibold">Manual student</h3><div className="mt-2 space-y-3"><Field label="Student name"><Input value={guestName} onChange={(event) => setGuestName(event.target.value)} /></Field><Field label="Email (optional)"><Input type="email" value={guestEmail} onChange={(event) => setGuestEmail(event.target.value)} /></Field><Field label="Organization (optional)"><Input value={guestOrganization} onChange={(event) => setGuestOrganization(event.target.value)} /></Field>{detail.customFields.filter((field) => field.appliesTo === "ROSTER").map((field) => <CustomRosterField key={field.id} field={field} value={guestCustomValues[field.id]} onChange={(value) => setGuestCustomValues((current) => ({ ...current, [field.id]: value }))} />)}<Button variant="secondary" disabled={busy || guestName.trim().length < 2 || (guestEmail.trim().length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guestEmail.trim()))} onClick={() => void addManualStudent()}>Add student</Button></div></div>
          </div>
        </details>
      </Card> : null}

      <Card className="no-print mb-4 p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div><div className="kicker">Training category</div><div className="font-semibold">{detail.trainingCategory.replaceAll("_", " ")}</div></div>
          <div><div className="kicker">Credit</div><div className="font-semibold">{detail.creditHours > 0 ? `${detail.creditHours} hr` : "Uses scheduled duration"}</div></div>
          <div><div className="kicker">Record</div><div className="font-semibold">{detail.sections.length ? "Attendance + skills checklist" : "Attendance-only training sheet"}</div></div>
        </div>
        {detail.notes ? <div className="mt-3 border-t border-navy-100 pt-3"><div className="kicker">Description / notes</div><p className="mt-1 whitespace-pre-wrap text-sm text-navy-600">{detail.notes}</p></div> : null}
      </Card>

      {canAssignBooks ? <Card className="no-print mb-4 space-y-3 p-4">
        <h2 className="text-xl font-bold">Connect this class to Task Books</h2>
        <p className="text-sm text-navy-600">Assign one published Task Book to selected department members on this roster. Attendance and group training are recorded once in the class; each student's skill results, Task Book evidence, and evaluator approvals remain individual. Completed, instructor-approved class PASS results can be linked as evidence on the member's Task Book assignment when the skill matches or an approved equivalency exists. A completed Task Book contributes to qualification readiness but never grants authorization automatically.</p>
        <Field label="Published Task Book"><Select value={assignBookId} onChange={(event) => setAssignBookId(event.target.value)}>
          <option value="">Choose Task Book…</option>{books.map((book) => <option key={book.id} value={book.id}>{book.title}</option>)}
        </Select></Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => setAssignMemberIds(detail.roster.filter((item) => item.membershipId && item.attendance === "PRESENT").map((item) => item.membershipId!))}>Select present members</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setAssignMemberIds(detail.roster.filter((item) => item.membershipId).map((item) => item.membershipId!))}>Select entire department roster</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setAssignMemberIds([])}>Clear</Button>
        </div>
        <div className="max-h-56 space-y-1 overflow-y-auto">
          {detail.roster.filter((item) => item.membershipId).map((item) => <label key={item.id} className="flex min-h-11 items-center gap-3 rounded-md border border-navy-200 p-2 text-sm">
            <input type="checkbox" checked={assignMemberIds.includes(item.membershipId!)} disabled={busy} onChange={(event) => setAssignMemberIds((ids) => event.target.checked ? [...ids, item.membershipId!] : ids.filter((id) => id !== item.membershipId))} />
            <span>{item.name} <span className="text-navy-500">· {item.attendance}</span></span>
          </label>)}
        </div>
        <Button disabled={busy || !assignBookId || !assignMemberIds.length} onClick={() => void assignBookToRoster()}>{busy ? "Working…" : `Assign Task Book to ${assignMemberIds.length} selected`}</Button>
        {assignMessage ? <p role="status" className="text-sm text-navy-700">{assignMessage} <Link href="/task-book-progress" className="font-semibold text-fire underline">View progress</Link></p> : null}
        {linkedAssignments.some((item) => detail.roster.some((student) => student.membershipId === item.memberId)) ? <div className="space-y-2 rounded-md bg-navy-50 p-3">
          <h3 className="text-sm font-bold">Roster Task Book progress</h3>
          {detail.roster.filter((item) => item.membershipId).map((item) => {
            const assignments = linkedAssignments.filter((assignment) => assignment.memberId === item.membershipId);
            return assignments.length ? <div key={item.id} className="border-b border-navy-200 pb-2 text-sm">
              <strong>{item.name}</strong>
              {assignments.map((assignment) => <Link key={assignment.id} href={`/assignments/${assignment.id}`} className="mt-1 flex justify-between gap-2 text-fire underline">
                <span>{assignment.taskBookTitle}</span><span>{assignment.status.replaceAll("_", " ")} · {assignment.progress}%</span>
              </Link>)}
            </div> : null;
          })}
          <p className="text-xs text-navy-600">Class PASS results are evidence only after class completion and instructor approval. Task Book requirement sign-offs and qualification authorization are separate.</p>
        </div> : null}
        <Link href="/task-books/equivalencies" className="block text-sm font-semibold text-fire underline">Manage department-approved skill evidence matches</Link>
      </Card> : null}
      <section className="print-page hidden print:block">
        <h1 className="text-2xl font-bold">{detail.title} — Class roster</h1>
        <p className="mt-1 text-sm">{formatDate(detail.startsAt)} · {detail.location || "Location not recorded"} · {detail.checklistTitle} v{detail.checklistVersion}</p>
        <table className="mt-5 w-full border-collapse text-sm">
          <thead><tr><th className="border p-2 text-left">Name</th><th className="border p-2 text-left">Email</th><th className="border p-2">Attendance</th><th className="border p-2">Test score</th><th className="border p-2">CCF score</th><th className="border p-2">Pass/fail</th></tr></thead>
          <tbody>{detail.roster.map((item) => <tr key={item.id}><td className="border p-2">{item.name}</td><td className="border p-2">{item.email}</td><td className="border p-2 text-center">{item.attendance}</td><td className="border p-2 text-center">{score(item.writtenScore)}</td><td className="border p-2 text-center">{score(item.ccfScore)}</td><td className="border p-2 text-center">{resultLabels[item.finalResult] || item.finalResult}</td></tr>)}</tbody>
        </table>
      </section>
      {detail.classType === "CPR" ? <><SectionReport title="Adult skills checklist" sections={adultSections} roster={detail.roster} /><SectionReport title="Infant / child skills checklist" sections={pediatricSections} roster={detail.roster} /></> : <SectionReport title="Skills checklist results" sections={detail.sections} roster={detail.roster} />}

      {detail.sections.some((section) => section.skills.length > 0) && detail.status !== "COMPLETE" ? (
        <Card className="no-print mb-4 p-4">
          <h2 className="text-xl font-bold">Group skill recording</h2>
          <p className="mt-1 text-sm text-navy-600">Choose one skill, record each present member&apos;s observed result, then save the selected results together. Each result is still recorded individually.</p>
          <label htmlFor="group-skill" className="mt-3 block text-sm font-semibold">Skill to evaluate</label>
          <select id="group-skill" className="mt-1 min-h-12 w-full rounded-md border border-navy-200 bg-white p-3" value={groupSkillId} onChange={(e) => { setGroupSkillId(e.target.value); setGroupDrafts({}); setGroupSkillMessage(""); }}>
            <option value="">Choose a skill</option>
            {detail.sections.flatMap((section) => section.skills).map((skill) => <option key={skill.id} value={skill.id}>{skill.title}</option>)}
          </select>
          {groupSkillId ? <div className="mt-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-navy-50 p-3 text-sm">
              <span className="font-semibold">{detail.roster.filter((member) => member.attendance === "PRESENT" && member.results.some((item) => item.requirementId === groupSkillId && item.result !== "NOT_EVALUATED")).length} / {detail.roster.filter((member) => member.attendance === "PRESENT").length} present students already recorded</span>
              <span>{Object.values(groupDrafts).filter((item) => item.result).length} staged to save</span>
            </div>
            {detail.roster.filter((member) => member.attendance === "PRESENT").map((member) => {
              const prior = member.results.find((item) => item.requirementId === groupSkillId);
              const draft = groupDrafts[member.id] || { result: "" as const, notes: "" };
              return <div key={member.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-navy-200 p-3">
                <div className="min-w-40"><div className="font-semibold">{member.name}</div><div className="text-xs text-navy-600">Saved: {prior ? resultLabels[prior.result] || prior.result : "Not evaluated"}</div></div>
                <div className="grid min-w-48 flex-1 gap-2 sm:max-w-md sm:grid-cols-2">
                  <Select aria-label={`${member.name} result`} value={draft.result} disabled={busy} onChange={(event) => { setGroupSkillMessage(""); setGroupDrafts((current) => ({ ...current, [member.id]: { ...draft, result: event.target.value as "PASS" | "FAIL" | "" } })); }}>
                    <option value="">Choose result</option><option value="PASS">Pass</option><option value="FAIL">Fail</option>
                  </Select>
                  {draft.result === "FAIL" ? <Field label="Correction note" required>
                    <Input aria-label={`${member.name} correction note (required)`} aria-invalid={needsCorrectionNote(draft.result, draft.notes)} placeholder="What must the student correct?" required value={draft.notes} disabled={busy} onChange={(event) => { setGroupSkillMessage(""); setGroupDrafts((current) => ({ ...current, [member.id]: { ...draft, notes: event.target.value } })); }} />
                  </Field> : null}
                </div>
              </div>;
            })}
            {groupCorrectionCount > 0 ? <p id="group-correction-required" role="status" className="text-sm font-semibold text-amber-900">Add a correction note for {groupCorrectionCount === 1 ? "the failed result" : `all ${groupCorrectionCount} failed results`} to save this batch.</p> : null}
            <Button disabled={busy || groupCorrectionCount > 0 || !Object.values(groupDrafts).some((item) => item.result)} aria-describedby={groupCorrectionCount > 0 ? "group-correction-required" : undefined} onClick={() => void submitGroupResults()}>{busy ? "Saving…" : `Save ${Object.values(groupDrafts).filter((item) => item.result).length} results together`}</Button>
          </div> : null}
          {groupSkillMessage ? <p role="status" aria-live="polite" className="mt-3 text-sm text-navy-700">{groupSkillMessage}</p> : null}
        </Card>
      ) : null}
      <div className="no-print grid gap-5 lg:grid-cols-[300px_1fr]">
        <Card className="h-fit p-4">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Class roster</h2><Badge tone={detail.status === "ACTIVE" ? "info" : detail.status === "COMPLETE" ? "current" : "neutral"}>{detail.status}</Badge></div>
          {detail.status !== "COMPLETE" ? <div className="mt-3 rounded-md border border-navy-200 p-3">
            <h3 className="font-semibold">Attendance</h3>
            <p className="mt-1 text-sm text-navy-600">{detail.roster.filter((item) => item.attendance === "PRESENT").length} present · {detail.roster.filter((item) => item.attendance === "ABSENT").length} absent · {detail.roster.filter((item) => item.attendance === "REGISTERED").length} unmarked</p>
            <Button className="mt-3 min-h-12 w-full" disabled={busy || !detail.roster.some((item) => item.attendance === "REGISTERED")} onClick={() => void markAttendance(detail.roster.filter((item) => item.attendance === "REGISTERED").map((item) => item.id), "PRESENT")}>Mark all remaining present</Button>
            <p className="mt-2 text-xs text-navy-600">Only unmarked members change; existing decisions are preserved.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setGroupSelection(detail.roster.filter((item) => item.attendance === "REGISTERED").map((item) => item.id))}>Select unmarked</Button>
              <Button variant="secondary" disabled={busy} onClick={() => setGroupSelection([])}>Clear</Button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button disabled={busy || !groupSelection.length} onClick={() => void markAttendance(groupSelection, "PRESENT")}>Present ({groupSelection.length})</Button>
              <Button variant="secondary" disabled={busy || !groupSelection.length} onClick={() => void markAttendance(groupSelection, "ABSENT")}>Absent ({groupSelection.length})</Button>
            </div>
            {groupMessage ? <p role="status" className="mt-2 text-sm text-navy-700">{groupMessage}</p> : null}
          </div> : null}
          <div className="mt-3 space-y-2">
            {detail.roster.map((item) => (
              <div key={item.id} className="flex items-center gap-2">
                {detail.status !== "COMPLETE" ? <input aria-label={`Select ${item.name} for attendance`} type="checkbox" className="h-5 w-5 shrink-0" checked={groupSelection.includes(item.id)} disabled={busy} onChange={(e) => setGroupSelection((current) => e.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id))} /> : null}
              <button onClick={() => setStudentId(item.id)} className={`min-h-12 w-full rounded-md border p-3 text-left ${studentId === item.id ? "border-fire bg-fire-soft" : "border-navy-200 bg-white"}`}>
                <div className="flex items-center justify-between gap-2"><span className="font-semibold">{item.name}{item.isGuest ? <span className="ml-2 text-xs font-normal text-navy-500">Guest</span> : null}</span><Badge tone={tone(item.finalResult)}>{resultLabels[item.finalResult] || item.finalResult}</Badge></div>
                <p className="mt-1 text-xs text-navy-500">{item.attendance} · {item.results.length} results recorded</p>
                {detail.customFields.filter((field) => field.appliesTo === "ROSTER" && item.customValues?.[field.id] != null && item.customValues[field.id] !== "").length ? <p className="mt-1 text-xs text-navy-700">{detail.customFields.filter((field) => field.appliesTo === "ROSTER" && item.customValues?.[field.id] != null && item.customValues[field.id] !== "").map((field) => `${field.label}: ${field.type === "LAST4" ? `••${String(item.customValues[field.id]).slice(-2)}` : String(item.customValues[field.id])}`).join(" · ")}</p> : null}
              </button>
              {detail.status !== "COMPLETE" ? <div className="flex shrink-0 gap-1">
                <button type="button" aria-label={`Mark ${item.name} present`} disabled={busy} onClick={() => void markAttendance([item.id], "PRESENT")} className={`min-h-11 min-w-11 rounded-md border px-2 font-bold ${item.attendance === "PRESENT" ? "border-green-700 bg-green-100 text-green-900" : "border-navy-200 bg-white text-navy-900"}`}>✓</button>
                <button type="button" aria-label={`Mark ${item.name} absent`} disabled={busy} onClick={() => void markAttendance([item.id], "ABSENT")} className={`min-h-11 min-w-11 rounded-md border px-2 font-bold ${item.attendance === "ABSENT" ? "border-red-700 bg-red-100 text-red-900" : "border-navy-200 bg-white text-navy-900"}`}>×</button>
              </div> : null}</div>
            ))}
          </div>
        </Card>

        {student ? <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-bold">{student.name}</h2><p className="text-sm text-navy-500">{student.email}{student.isGuest ? " · Guest registration" : ""}{student.organization ? ` · ${student.organization}` : ""}</p></div><Badge tone={tone(student.finalResult)}>{resultLabels[student.finalResult] || student.finalResult}</Badge></div>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <Field label="Attendance"><Select value={student.attendance} disabled={busy || detail.status === "COMPLETE"} onChange={(event) => updateStudent({ attendance: event.target.value })}><option>REGISTERED</option><option>PRESENT</option><option>ABSENT</option><option>EXCUSED</option></Select></Field>
              {showWrittenScore ? <Field label={`Written test score (%)${detail.gradingConfig?.writtenTestPassPercent != null ? ` · pass ≥${detail.gradingConfig.writtenTestPassPercent}%` : ""}`}><Input type="number" min="0" max="100" value={student.writtenScore ?? ""} disabled={busy || detail.status === "COMPLETE"} onBlur={(event) => updateStudent({ writtenScore: event.target.value === "" ? null : Number(event.target.value) })} onChange={(event) => setDetail({ ...detail, roster: detail.roster.map((item) => item.id === student.id ? { ...item, writtenScore: event.target.value === "" ? null : Number(event.target.value) } : item) })} /></Field> : null}
              {showCcfScore ? <Field label={`CCF score (%)${detail.gradingConfig?.ccfPassPercent != null ? ` · pass ≥${detail.gradingConfig.ccfPassPercent}%` : ""}`}><Input type="number" min="0" max="100" value={student.ccfScore ?? ""} disabled={busy || detail.status === "COMPLETE"} onBlur={(event) => updateStudent({ ccfScore: event.target.value === "" ? null : Number(event.target.value) })} onChange={(event) => setDetail({ ...detail, roster: detail.roster.map((item) => item.id === student.id ? { ...item, ccfScore: event.target.value === "" ? null : Number(event.target.value) } : item) })} /></Field> : null}
            </div>
          </Card>

          {detail.customFields.some((field) => field.appliesTo === "ROSTER") ? <Card className="p-4">
            <h3 className="mb-1 font-semibold">Roster requirements</h3><p className="mb-3 text-sm text-navy-600">Complete department-defined student information required by this template.</p>
            <div className="grid gap-3 sm:grid-cols-2">{detail.customFields.filter((field) => field.appliesTo === "ROSTER").map((field) => <CustomRosterField key={field.id} field={field} value={student.customValues?.[field.id]} disabled={busy || detail.status === "COMPLETE"} onChange={(value) => {
              const customValues = { ...student.customValues, [field.id]: value };
              setDetail((current) => current ? { ...current, roster: current.roster.map((item) => item.id === student.id ? { ...item, customValues } : item) } : current);
              if (["STATE", "CHECKBOX", "PASS_FAIL"].includes(field.type)) void updateStudent({ customValues });
            }} onBlur={() => void updateStudent({ customValues: student.customValues })} />)}</div>
            {detail.customFields.some((field) => field.type === "LAST4" && field.appliesTo === "ROSTER") ? <p className="mt-3 text-xs text-amber-800">Last-four identifier values are masked in the roster list. Limit access to this class roster to authorized instructors.</p> : null}
          </Card> : null}
          {detail.customFields.some((field) => field.appliesTo !== "ROSTER") ? <Card className="p-4">
            <h3 className="mb-3 font-semibold">Additional training results</h3>
            <div className="grid gap-3 sm:grid-cols-2">{detail.customFields.filter((field) => field.appliesTo !== "ROSTER").map((field) => <CustomRosterField key={field.id} field={field} value={student.customValues?.[field.id]} disabled={busy || detail.status === "COMPLETE"} onChange={(value) => {
              const customValues = { ...student.customValues, [field.id]: value };
              setDetail((current) => current ? { ...current, roster: current.roster.map((item) => item.id === student.id ? { ...item, customValues } : item) } : current);
              if (["STATE", "CHECKBOX", "PASS_FAIL"].includes(field.type)) void updateStudent({ customValues });
            }} onBlur={() => void updateStudent({ customValues: student.customValues })} />)}</div>
          </Card> : null}

          {detail.sections.length === 0 ? <Card className="p-5"><h2 className="font-bold">Attendance-only training</h2><p className="mt-1 text-sm text-navy-600">Mark each member Present, Absent, or Excused. When attendance is complete, choose Complete training. Present department members will receive the training credit in Training Hours.</p></Card> : null}
          {detail.sections.map((section) => <Card key={section.id} className="overflow-hidden"><div className="border-b border-navy-100 bg-navy-50 px-4 py-3"><h2 className="font-bold">{section.title}</h2>{section.description ? <p className="text-sm text-navy-500">{section.description}</p> : null}</div><div className="divide-y divide-navy-100">{section.skills.map((skill) => {
            const existing = results.get(skill.id);
            return <div key={skill.id} className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><div className="flex items-center gap-2"><h3 className="font-semibold">{skill.title}</h3>{skill.required ? <Badge tone="fire">Required</Badge> : null}</div>{skill.description ? <p className="mt-1 text-sm text-navy-500">{skill.description}</p> : null}{existing ? <p className="mt-2 text-xs text-navy-500">Recorded by {existing.evaluatorName} · {new Date(existing.evaluatedAt).toLocaleString()}{existing.notes ? ` · ${existing.notes}` : ""}</p> : <p className="mt-2 text-xs font-semibold text-navy-400">No result recorded</p>}</div><Badge tone={tone(existing?.result || "NOT_EVALUATED")}>{resultLabels[existing?.result || "NOT_EVALUATED"]}</Badge></div><div className="mt-3 flex flex-wrap items-end gap-2"><Field label="Score (0–100)"><Input type="number" min="0" max="100" className="w-28" value={skillScores[skill.id] ?? (existing?.numericScore?.toString() || "")} disabled={busy || detail.status === "COMPLETE"} onChange={(event) => setSkillScores((current) => ({ ...current, [skill.id]: event.target.value }))} /></Field><Button variant="success" disabled={busy || detail.status === "COMPLETE"} onClick={() => record(skill, "PASS")}>Pass</Button><Button variant="secondary" disabled={busy || detail.status === "COMPLETE"} onClick={() => record(skill, "NEEDS_REMEDIATION")}>Remediation</Button><Button variant="danger" disabled={busy || detail.status === "COMPLETE"} onClick={() => record(skill, "FAIL")}>Fail</Button><Button variant="ghost" disabled={busy || detail.status === "COMPLETE"} onClick={() => record(skill, "NOT_APPLICABLE")}>N/A</Button></div></div>;
          })}</div></Card>)}
        </div> : null}
      </div>

      <Modal open={closeOpen} title="Finish Training Sheet documentation" onClose={() => setCloseOpen(false)}>
        <p className="mb-4 text-sm text-navy-600">Finish the administrative record after teaching. Saving a draft does not close training or remove it from Needs Attention. Approval locks grading and moves the sheet to Awaiting RMS Entry.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Actual start time"><Input type="datetime-local" required value={docStart} onChange={(event) => setDocStart(event.target.value)} /></Field>
          <Field label="Actual end time" required><Input type="datetime-local" aria-required="true" value={docEnd} onChange={(event) => setDocEnd(event.target.value)} /></Field>
          <p className="font-semibold sm:col-span-2">Training hours: {computedHours == null ? "Set start and end times" : computedHours.toFixed(2)}</p>
        </div>
        {detail.proctors.length === 0 ? <div className="mt-4 rounded-md border border-navy-200 p-3">
          <Field label="Instructor or proctor" required hint={availableProctors.length ? "Select an approved instructor or proctor, then assign them to the sheet." : "No approved proctors are available here. Ask your training officer to review instructor access."}>
            <Select value={closeoutProctor} onChange={(event) => setCloseoutProctor(event.target.value)} aria-required="true" disabled={busy || !availableProctors.length}>
              <option value="">Choose instructor or proctor</option>
              {availableProctors.map(({ userId, name }) => <option key={userId} value={userId}>{name}</option>)}
            </Select>
          </Field>
          <Button variant="secondary" className="mt-2" disabled={busy || !closeoutProctor} onClick={assignCloseoutProctor}>Assign instructor or proctor</Button>
        </div> : <p className="mt-3 text-sm text-navy-600"><strong>Instructor / proctor:</strong> {detail.proctors.map(({ name }) => name).join(", ")}</p>}
        <section className="mt-4 space-y-3">
          {closeoutOptionsError ? <p role="status" className="text-sm text-warn">Some saved choices could not load. The current sheet settings are still available.</p> : null}
          <Field label="Training category"><Select value={closeoutTemplateId} onChange={(event) => { setCloseoutTemplateId(event.target.value); setCloseoutCeSetId(""); }}>
            <option value="">Keep current: {detail.templateName || detail.trainingCategory.replaceAll("_", " ")}</option>
            {closeoutTemplates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
          </Select></Field>
          {closeoutCeSets.length ? <Field label="CE category set"><Select value={closeoutCeSetId} onChange={(event) => setCloseoutCeSetId(event.target.value)}>
            <option value="">Use the sheet’s categories</option>
            {closeoutCeSets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </Select></Field> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Station / facility"><Input value={trainingForm.station} onChange={(event) => setTrainingForm((current) => ({ ...current, station: event.target.value }))} placeholder="Station 181" /></Field>
            <Field label="Shift / platoon"><Select value={trainingForm.shift} onChange={(event) => setTrainingForm((current) => ({ ...current, shift: event.target.value }))}>
              {[...new Set(["", "A", "B", "C", "DAY", "NIGHT", trainingForm.shift])].map((shift) => <option key={shift} value={shift}>{shift || "Not selected"}</option>)}
            </Select></Field>
          </div>
          <Field label="Short class description / objectives" required={documentationSheet?.requiredFields?.includes("DESCRIPTION")}>
            <TextArea rows={4} value={trainingForm.narrative} onChange={(event) => setTrainingForm((current) => ({ ...current, narrative: event.target.value }))} placeholder="Briefly describe what was taught and practiced" />
          </Field>
          {legacyStructured ? <p className="text-xs text-navy-500">Additional details from an older sheet are kept in its record.</p> : null}
          {closeoutCategories.length ? <div className="space-y-3 rounded-lg border border-navy-200 p-4">
            <h3 className="font-bold">Assign CE hours by category</h3>
            <p className="text-sm text-navy-600">Use 0.25-hour increments. Total credit cannot exceed the rounded training hours.</p>
            <div className="grid gap-3 sm:grid-cols-2">{closeoutCategories.map((category) => <Field key={category} label={`${category} hours`}>
              <Input type="number" min="0" max="24" step="0.25" value={docCeCredits[category] || ""} onChange={(event) => {
                const value = Number(event.target.value);
                setDocCeCredits((current) => ({ ...current, [category]: Number.isFinite(value) && value >= 0 ? value : 0 }));
              }} />
            </Field>)}</div>
            <p className="font-semibold">Total CE credit: {documentationDraft.ceHours.reduce((sum, value) => sum + value, 0).toFixed(2)} hours</p>
          </div> : null}
        </section>
        <div className="mt-4 rounded-md border border-navy-200 p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2"><strong>Class roster ({detail.roster.length})</strong><span>Attendance confirmed: {detail.roster.filter((item) => item.attendance !== "REGISTERED").length}/{detail.roster.length}</span></div>
          {detail.roster.length ? <div className="mt-3 divide-y divide-navy-100 rounded-md border border-navy-100">
            {detail.roster.map((student) => <div key={student.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2">
              <div><span className="font-semibold">{student.name}</span>{student.isGuest ? <span className="ml-2 text-xs text-navy-500">Guest</span> : null}</div>
              <div className="text-right text-xs text-navy-600">{student.attendance.replaceAll("_", " ")}{student.writtenScore != null ? ` · Test ${score(student.writtenScore)}` : ""}{student.ccfScore != null ? ` · CCF ${score(student.ccfScore)}` : ""} · {resultLabels[student.finalResult] || student.finalResult.replaceAll("_", " ")}</div>
            </div>)}
          </div> : <p className="mt-2 text-navy-600">No students are on the roster yet.</p>}
        </div>
        <div id="closeout-approval-readiness" role="status" aria-live="polite" aria-atomic="true" className={`mt-4 rounded-md border p-3 text-sm ${draftApprovalBlockers.length ? "border-amber-200 bg-amber-50 text-amber-950" : "border-green-200 bg-green-50 text-green-950"}`}>
          {draftApprovalBlockers.length ? <><p className="font-semibold">To approve and close</p><ul className="mt-1 list-disc pl-5">{draftApprovalBlockers.map((item) => <li key={item.code}>{item.message}</li>)}</ul></> : <p className="font-semibold">Ready for approval. Confirming entry into RMS is a separate step.</p>}
        </div>
        {documentationError ? <p role="alert" className="mt-3 text-sm font-semibold text-red-800">{documentationError}</p> : null}
        <div className="mt-5 flex flex-wrap gap-2">
          <Button disabled={busy || draftSaveBlockers.length > 0} aria-describedby={draftSaveBlockers.length ? "closeout-approval-readiness" : undefined} onClick={() => saveDocumentation(false)}>{busy ? "Saving…" : "Save documentation"}</Button>
          <Button variant="success" disabled={busy || draftApprovalBlockers.length > 0} aria-describedby="closeout-approval-readiness" onClick={() => saveDocumentation(true)}>Approve &amp; close training</Button>
          <Button variant="secondary" disabled={busy} onClick={() => setCloseOpen(false)}>Keep editing</Button>
        </div>
      </Modal>
      <Modal open={rmsOpen} title="Confirm entry into department RMS" onClose={() => setRmsOpen(false)}>
        <p className="mb-4 text-sm text-navy-600">Only confirm after the official training record has actually been entered into your department RMS. This clears the Training Sheet from Needs Attention.</p>
        {detail.gradingConfig.rmsEntryCategories?.length ? <div className="rounded-lg border border-navy-200 bg-navy-50 p-3 text-sm"><strong>Use these RMS categories:</strong><ul className="mt-1 list-disc pl-5">{detail.gradingConfig.rmsEntryCategories.map((category) => <li key={category}>{category}</li>)}</ul></div> : null}
        <Field label="RMS record/reference (optional)"><Input value={rmsReference} onChange={(event) => setRmsReference(event.target.value)} /></Field>
        <div className="mt-3"><Field label="RMS entry note (optional)"><TextArea rows={3} value={rmsNote} onChange={(event) => setRmsNote(event.target.value)} /></Field></div>
        <div className="mt-5 flex gap-2"><Button variant="success" disabled={busy} onClick={confirmRmsEntry}>Confirm Entered into RMS</Button><Button variant="secondary" disabled={busy} onClick={() => setRmsOpen(false)}>Cancel</Button></div>
      </Modal>
      <Modal open={Boolean(correction)} title={correction?.result === "FAIL" ? "Record failed skill" : "Record remediation needed"} onClose={() => setCorrection(null)}>
        <Field label="Correction note (required)" required hint="Describe what the student must correct. This note stays with the result and appears for the training captain."><TextArea rows={5} required autoFocus aria-invalid={!correctionNotes.trim()} value={correctionNotes} onChange={(event) => { setCorrectionNotes(event.target.value); setCorrectionError(null); }} /></Field>
        {correctionError ? <p role="alert" className="mt-2 text-sm font-semibold text-red-800">{correctionError}</p> : null}
        <div className="mt-4 flex gap-2"><Button variant={correction?.result === "FAIL" ? "danger" : "primary"} disabled={busy || !correctionNotes.trim()} onClick={() => correction && record(correction.skill, correction.result, correctionNotes)}>Save result</Button><Button variant="secondary" onClick={() => setCorrection(null)}>Cancel</Button></div>
      </Modal>
    </div>
  );
}
