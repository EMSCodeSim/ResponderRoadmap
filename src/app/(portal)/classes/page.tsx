"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { bundledFireOpsCatalog, loadFireOpsCatalog, getFireOpsDrill } from "@/lib/fireops-drills";
import { Badge, Button, EmptyState, Field, Flash, Input, Modal, PageHeader, Select, TextArea } from "@/components/ui";
import { formatDate } from "@/lib/dates";
import { trainingSheetInputToIso, trainingSheetLocalInputValue } from "@/lib/training-sheet-local-time";
import { EMS_CE_CATEGORIES, emsCreditSummary } from "@/lib/ems-ce-categories";
import { TrainingRecordDeleteButton, useTrainingCleanup } from "@/components/training-library-actions";

type ClassRow = {
  id: string;
  title: string;
  classType: string;
  trainingCategory: string;
  creditHours: number;
  checklistTitle: string;
  checklistVersion: string;
  startsAt: string;
  location: string;
  status: string;
  rmsStatus: string;
  instructorApprovedAt: string | null;
  rmsEnteredAt: string | null;
  rosterCount: number;
  completeCount: number;
  proctors: string[];
};

type SignedRequirement = { id: string; title: string; completion?: { status: string; completedAt?: string | null; evidence?: Array<{ id: string }>; signOffs?: Array<{ id: string; result: string; evaluatorName: string; signedAt: string; approvalLevel: string }> } | null };
type SourceDetail = { sections: Array<{ title: string; requirements: SignedRequirement[] }> };
type SourceAssignment = { id: string; templateId: string; memberName: string; progress: number; status: string; complete: number; totalRequired: number; pendingApproval: number }; 
type CEAllocation = { category: string; hours: number };
type GradingConfig = { writtenTestEnabled: boolean; writtenTestPassPercent: number | null; ccfEnabled: boolean; ccfPassPercent: number | null };
type TrainingSheetTemplate = { id: string; name: string; defaultTitle: string; classType: string; trainingCategory: string; topic: string; creditHours: number; checklistVersionId: string | null; location: string; notes: string; selfRegistration: boolean; proctorUserIds: string[]; ceCredits: CEAllocation[]; gradingConfig: GradingConfig; };
type CEGroup = { id: string; name: string; categories: string[] };
type TrainingComponent = { id: string; kind: "GRADING" | "EMS_CE_LIST"; name: string; data: { ceGroups?: CEGroup[]; ceCredits?: CEAllocation[] } };

type Setup = {
  canCreate?: boolean;
  checklists: Array<{ id: string; title: string; version: string; skillCount: number }>;
  members: Array<{ id: string; name: string; rank: string | null }>;
  proctors: Array<{ userId: string; name: string; role: string }>;
  requiredFields: string[];
};

const emptyForm = {
  title: "",
  classType: "GENERAL",
  checklistVersionId: "",
  trainingCategory: "COMPANY",
  creditHours: "",
  startsAt: "",
  endsAt: "",
  location: "",
  notes: "",
  membershipIds: [] as string[],
  selfRegistration: false,
  proctorUserIds: [] as string[],
};

export default function ClassesPage() {
  const [rows, setRows] = useState<ClassRow[]>([]);
  const [libraryStatus, setLibraryStatus] = useState<"loading" | "error" | "ready">("loading");
  const { canManage, cleanup, refresh: refreshCleanup } = useTrainingCleanup();
  const [sourceAssignments, setSourceAssignments] = useState<SourceAssignment[] | null>(null);
  const [sourceAssignmentError, setSourceAssignmentError] = useState("");
  const [selectedSourceMember, setSelectedSourceMember] = useState("");
  const [selectedSourceDetail, setSelectedSourceDetail] = useState<SourceDetail | null>(null);
  const [sourceDetailBusy, setSourceDetailBusy] = useState(false);
  const [sourceDetailError, setSourceDetailError] = useState("");
  async function reviewSourceMember(id: string) {
    setSelectedSourceMember(id);
    setSelectedSourceDetail(null);
    setSourceDetailError("");
    setSourceDetailBusy(true);
    try { setSelectedSourceDetail(await api<SourceDetail>(`assignments/${encodeURIComponent(id)}`)); }
    catch { setSourceDetailError("Unable to read signed evaluation details for this member."); }
    finally { setSourceDetailBusy(false); }
  }
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  const [sheetFilter, setSheetFilter] = useState("all");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [templates, setTemplates] = useState<TrainingSheetTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [templateLoadError, setTemplateLoadError] = useState("");
  const [components, setComponents] = useState<TrainingComponent[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [selectedGradingComponentId, setSelectedGradingComponentId] = useState("");
  const [selectedCeComponentId, setSelectedCeComponentId] = useState("");
  const [selectedCeGroupName, setSelectedCeGroupName] = useState("");
  const [componentCeCredits, setComponentCeCredits] = useState<Record<string, number>>({});
  const [showAdvancedSetup, setShowAdvancedSetup] = useState(false);
  const [showRosterSetup, setShowRosterSetup] = useState(false);
  const [showChecklistSetup, setShowChecklistSetup] = useState(false);
  const [templateCategory, setTemplateCategory] = useState("");
  const [emsCeMode, setEmsCeMode] = useState(false);
  const [emsCredits, setEmsCredits] = useState<Record<string, number>>({});
  const [fireCeMode, setFireCeMode] = useState(false);
  const [fireCredits, setFireCredits] = useState<Record<string, number>>({});
  const [form, setForm] = useState(emptyForm);
  const [fireOpsId, setFireOpsId] = useState("");
  const [fireOpsCatalog, setFireOpsCatalog] = useState(bundledFireOpsCatalog);
  const [fireOpsReady, setFireOpsReady] = useState(false);
  useEffect(() => { let active = true; void loadFireOpsCatalog().then(c => { if(active) {setFireOpsCatalog(c);setFireOpsReady(true);} }); return () => {active=false;}; }, []);
  const fireOpsOpened = useRef(false);
  const [stationChecklistIds, setStationChecklistIds] = useState<string[]>([]);
  const [stationProctors, setStationProctors] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [quickMode, setQuickMode] = useState(false);
  const [showQuickSetup, setShowQuickSetup] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const quickAddOpened = useRef(false);
  const templateOpened = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refreshTemplates() {
    setTemplatesLoading(true);
    setTemplateLoadError("");
    try {
      setTemplates(await api<TrainingSheetTemplate[]>("training-sheet-templates"));
    } catch (err) {
      setTemplates([]);
      setTemplateLoadError(err instanceof Error ? err.message : "Unable to load training templates.");
    } finally {
      setTemplatesLoading(false);
    }
  }

  async function load() {
    setLibraryStatus("loading");
    try {
      setRows(await api<ClassRow[]>("classes"));
      setLibraryStatus("ready");
    } catch {
      setLibraryStatus("error");
    }
  }

  useEffect(() => {
    void load();
    api<Setup>("classes/setup").then(setSetup).catch(() => setSetup(null));
    void refreshTemplates();
    api<TrainingComponent[]>("training-sheet-components").then(setComponents).catch(() => setComponents([]));
    if (new URLSearchParams(window.location.search).get("status") === "complete") setSheetFilter("complete");
  }, []);

  useEffect(() => {
    if (!setup || quickAddOpened.current) return;
    const params = new URLSearchParams(window.location.search);
    if ((!setup.canCreate) || (params.get("quick") !== "1" && params.get("mode") !== "class")) return;
    quickAddOpened.current = true;
    openTraining(params.get("quick") === "1");
  }, [setup]);

  useEffect(() => {
    if (!setup) return;
    const params = new URLSearchParams(window.location.search);
    const sourceId = params.get("sourceTaskBookId");
    if (!sourceId || params.get("quick") !== "1") return;
    let cancelled = false;
    api<{ id: string; title: string; status: string; templateKind?: string }>(`task-books/${encodeURIComponent(sourceId)}`)
      .then((source) => {
        if (cancelled) return;
        if (source.id !== sourceId || source.status !== "ACTIVE" || source.templateKind === "TRAINING_TASK") {
          setError("Only published Task Books can be used as a Training Sheet source.");
          return;
        }
        const sourceTitle = source.title.trim().slice(0, 160) || "Task Book skills training";
        setForm((previous) => ({
          ...previous,
          title: sourceTitle,
          notes: `Source Task Book: ${sourceTitle} (ID: ${source.id}). Verify attendance and evaluation evidence before awarding credit. Do not count previously recorded training hours twice.`,
        }));
      })
      .catch(() => { if (!cancelled) setError("Unable to verify the source Task Book. Start from a published Task Book you can access."); });
    return () => { cancelled = true; };
  }, [setup]);

  useEffect(() => {
    const sourceId = new URLSearchParams(window.location.search).get("sourceTaskBookId");
    if (!sourceId) return;
    let cancelled = false;
    api<SourceAssignment[]>("assignments")
      .then((items) => { if (!cancelled) setSourceAssignments(items.filter((item) => item.templateId === sourceId)); })
      .catch(() => { if (!cancelled) setSourceAssignmentError("Assignment summary unavailable. Review Task Book records before awarding credit."); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (templateOpened.current || !setup || !templates.length) return;
    const id = new URLSearchParams(window.location.search).get("template");
    if (!id) return;
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    templateOpened.current = true;
    quickAddOpened.current = true;
    openTraining(false);
    setSelectedTemplateId(id);
    setShowChecklistSetup(true);
    setTemplateCategory(template.topic || "OTHER");
    setEmsCeMode(template.topic === "EMS" && (template.ceCredits || []).length > 0);
    setEmsCredits(template.topic === "EMS" ? Object.fromEntries((template.ceCredits || []).map((item) => [item.category, item.hours])) : {});
    setFireCeMode(template.topic !== "EMS" && (template.ceCredits || []).length > 0);
    setFireCredits(template.topic !== "EMS" ? Object.fromEntries((template.ceCredits || []).map((item) => [item.category, item.hours])) : {});
    setForm({
      ...emptyForm,
      title: template.defaultTitle || template.name,
      classType: template.classType,
      trainingCategory: template.trainingCategory,
      creditHours: template.creditHours ? String(template.creditHours) : "",
      checklistVersionId: template.checklistVersionId || "",
      location: template.location,
      notes: template.notes,
      selfRegistration: template.selfRegistration,
      proctorUserIds: template.proctorUserIds,
    });
  }, [setup, templates]);

  useEffect(() => {
    if (!setup || !fireOpsReady || fireOpsOpened.current) return;
    const params = new URLSearchParams(window.location.search);
    const id = params.get("fireopsDrill");
    if (!id) return;
    fireOpsOpened.current = true;
    if (params.has("template") || params.has("sourceTaskBookId") || params.has("quick") || params.has("mode")) {
      setError("Open the FireOpsSim drill without another training source.");
      return;
    }
    importFireOps(id);
  }, [setup, fireOpsReady]);

  function importFireOps(id: string) {
    const drill = getFireOpsDrill(id, fireOpsCatalog);
    if (!setup || !drill) { setError("FireOpsSim drill not found in the current catalog."); return; }
    openTraining(false);
    setShowAdvancedSetup(true);
    setForm(current => ({ ...current, title: drill.title.slice(0, 160), notes: drill.notes, creditHours: "" }));
    setError(null);
  }

  function toggle(key: "membershipIds" | "proctorUserIds", id: string) {
    const values = form[key];
    setForm({ ...form, [key]: values.includes(id) ? values.filter((item) => item !== id) : [...values, id] });
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setCreateError(null);
    try {
      if (form.classType === "CPR" && !form.checklistVersionId && !emsCeMode) {
        throw new Error("Select the department's published CPR skills checklist before creating this class.");
      }
      const emsTotal = Object.values(emsCredits).reduce((sum, hours) => sum + hours, 0);
      const fireTotal = Object.values(fireCredits).reduce((sum, hours) => sum + hours, 0);
      if (emsCeMode && emsTotal > 24) throw new Error("EMS credits cannot exceed 24 hours per training sheet.");
      if (fireCeMode && fireTotal > 24) throw new Error("CE allocations cannot exceed 24 hours per Training Sheet.");
      if (selectedCeComponentId && componentCeTotal > 24) throw new Error("CE credits cannot exceed 24 hours per training sheet.");
      const ceCredits = selectedCeComponentId
        ? Object.entries(componentCeCredits).filter(([, hours]) => hours > 0).map(([category, hours]) => ({ category: `${selectedCeGroupName} — ${category}`.slice(0, 80), hours }))
        : emsCeMode
        ? Object.entries(emsCredits).filter(([, hours]) => hours > 0).map(([category, hours]) => ({ category, hours }))
        : fireCeMode
          ? Object.entries(fireCredits).filter(([, hours]) => hours > 0).map(([category, hours]) => ({ category, hours }))
          : undefined;
      const payload = selectedCeComponentId
        ? { ...form, creditHours: componentCeTotal, ceCredits, notes: [Object.entries(componentCeCredits).filter(([, hours]) => hours > 0).map(([category, hours]) => `${selectedCeGroupName} — ${category}: ${hours} hr`).join(" · "), form.notes.trim()].filter(Boolean).join("\n\n") }
        : emsCeMode
        ? { ...form, classType: "EMS", trainingCategory: "EMS", creditHours: emsTotal, ceCredits,
            notes: [emsCreditSummary(emsCredits), form.notes.trim()].filter(Boolean).join("\n\n") }
        : fireCeMode
          ? { ...form, creditHours: fireTotal || Number(form.creditHours || 0), ceCredits,
              notes: [Object.entries(fireCredits).filter(([, hours]) => hours > 0).map(([category, hours]) => `${category}: ${hours} hr`).join(" · "), form.notes.trim()].filter(Boolean).join("\n\n") }
          : form;
      const startsAt = trainingSheetInputToIso(form.startsAt);
      const endsAt = form.endsAt ? trainingSheetInputToIso(form.endsAt) : undefined;
      if (!startsAt || endsAt === null) throw new Error("Enter a valid local start time and end time.");
      if (endsAt && endsAt < startsAt) throw new Error("End time cannot be before the start.");
      const stations = stationChecklistIds.map((id, index) => ({ checklistVersionId: id, title: setup?.checklists.find((item) => item.id === id)?.title || `Station ${index + 1}`, proctorUserId: stationProctors[id] || form.proctorUserIds[0] || "" }));
      const created = await api<{ id: string }>(quickMode ? "classes/quick-draft" : "classes", { method: "POST", body: JSON.stringify({ ...payload, startsAt, endsAt, stations, ceCredits, trainingSheetTemplateId: selectedTemplateId || undefined, gradingComponentId: selectedGradingComponentId || undefined, ceComponentId: selectedCeComponentId || undefined }) });
      window.location.href = `/classes/${created.id}`;
    } catch (err) {
      setCreateError(err instanceof Error && err.message ? err.message : "Unable to create the Training Sheet. Please try again.");
      setBusy(false);
    }
  }

  function openTraining(quick = false) {
    if (!setup?.canCreate) return;
    const currentUser = setup?.proctors.find((item) => item.role === "TRAINING_OFFICER" || item.role === "DEPARTMENT_ADMINISTRATOR" || item.role === "INSTRUCTOR" || item.role === "EVALUATOR");
    setQuickMode(quick);
    setShowQuickSetup(false);
    setCreateError(null);
    setEmsCeMode(false);
    setEmsCredits({});
    setFireCeMode(false);
    setFireCredits({});
    setSelectedTemplateId("");
    setSelectedGradingComponentId("");
    setSelectedCeComponentId("");
    setSelectedCeGroupName("");
    setComponentCeCredits({});
    setStationChecklistIds([]);
    setStationProctors({});
    setShowAdvancedSetup(false);
    setShowRosterSetup(false);
    setShowChecklistSetup(false);
    setTemplateCategory("");
    setForm({ ...emptyForm, startsAt: trainingSheetLocalInputValue(new Date()), selfRegistration: !quick, proctorUserIds: !quick && currentUser ? [currentUser.userId] : [] });
    setOpen(true);
    if (!quick) void refreshTemplates();
  }

  function applyTemplate(id: string) {
    setSelectedTemplateId(id);
    setSelectedGradingComponentId("");
    setSelectedCeComponentId("");
    setSelectedCeGroupName("");
    setComponentCeCredits({});
    const template = templates.find((item) => item.id === id);
    if (!template) return;
    setTemplateCategory(template.topic || "OTHER");
    const allocations = template.ceCredits || [];
    const isEmsTemplate = template.topic === "EMS";
    setEmsCeMode(isEmsTemplate && allocations.length > 0);
    setEmsCredits(isEmsTemplate ? Object.fromEntries(allocations.map((item) => [item.category, item.hours])) : {});
    setFireCeMode(template.topic !== "EMS" && allocations.length > 0);
    setFireCredits(template.topic !== "EMS" ? Object.fromEntries(allocations.map((item) => [item.category, item.hours])) : {});
    setForm((current) => ({ ...current, title: template.defaultTitle || template.name, classType: template.classType, trainingCategory: template.trainingCategory, creditHours: template.creditHours ? String(template.creditHours) : "", checklistVersionId: template.checklistVersionId || "", location: template.location, notes: template.notes, selfRegistration: quickMode ? current.selfRegistration : template.selfRegistration, proctorUserIds: template.proctorUserIds }));
  }

  function applyCeComponent(id: string, groupName?: string) {
    setSelectedCeComponentId(id);
    setFireCeMode(false);
    setFireCredits({});
    setEmsCeMode(false);
    setEmsCredits({});
    const component = components.find((item) => item.id === id && item.kind === "EMS_CE_LIST");
    if (!component) {
      setSelectedCeGroupName("");
      setComponentCeCredits({});
      return;
    }
    const groups = component.data.ceGroups || (component.data.ceCredits?.length ? [{ id: "legacy-ems", name: "EMS", categories: component.data.ceCredits.map((item) => item.category) }] : []);
    const group = groups.find((item) => item.name === groupName) || groups[0];
    if (!group) {
      setSelectedCeGroupName("");
      setComponentCeCredits({});
      return;
    }
    setSelectedCeGroupName(group.name);
    setComponentCeCredits(Object.fromEntries(group.categories.map((category) => [category, 0])));
  }

  function applyCeGroup(groupName: string) {
    applyCeComponent(selectedCeComponentId, groupName);
  }

  const componentCeTotal = Object.values(componentCeCredits).reduce((sum, hours) => sum + hours, 0);
  const visibleRows = useMemo(() => rows.filter((row) => {
    const matchesSearch = [row.title, row.location, row.trainingCategory, row.classType].some((value) => value.toLowerCase().includes(search.trim().toLowerCase()));
    const matchesStatus = sheetFilter === "all" || (sheetFilter === "approved" && Boolean(row.instructorApprovedAt)) || (sheetFilter === "complete" && row.status === "COMPLETE") || (sheetFilter === "pending" && row.status !== "COMPLETE") || (sheetFilter === "rms-entered" && row.rmsStatus === "RMS_ENTERED") || (sheetFilter === "rms-needed" && row.rmsStatus !== "RMS_ENTERED" && row.status !== "CANCELLED");
    return matchesSearch && matchesStatus;
  }).sort((a, b) => sort === "oldest" ? new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() : new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime()), [rows, search, sort, sheetFilter]);
  const openSheetCount = rows.filter((row) => !["COMPLETE", "CANCELLED"].includes(row.status)).length;
  const actionNeededCount = rows.filter((row) => row.status !== "CANCELLED" && (
    row.status !== "COMPLETE" || !row.instructorApprovedAt || row.rmsStatus !== "RMS_ENTERED"
  )).length;

  function sheetAction(row: ClassRow) {
    if (row.status === "DRAFT") return "Continue setup";
    if (row.status !== "COMPLETE") return "Open training";
    if (!row.instructorApprovedAt) return "Review & approve";
    if (row.rmsStatus !== "RMS_ENTERED") return "Complete RMS handoff";
    return "View record";
  }


  return (
    <div>
      <PageHeader
        kicker="Training Sheet library"
        title="Department Training Sheets"
        description="Create, continue, review, and complete department Training Sheets using the same clear library format as Task Books."
      />
      <Flash message={error} tone="danger" />
      {setup?.canCreate ? <button type="button" onClick={() => openTraining(true)} className="fixed bottom-20 right-4 z-40 flex min-h-14 items-center rounded-full bg-fire px-5 text-sm font-bold text-white shadow-lg md:hidden" aria-label="Create quick training sheet">+ Quick training</button> : null}
      {libraryStatus === "loading" ? (
        <p role="status" className="my-4 text-sm text-navy-600">Loading Training Sheets…</p>
      ) : libraryStatus === "error" ? (
        <EmptyState title="Training Sheets couldn’t load" body="Try again to see the Training Sheets you can access." action={<Button variant="secondary" onClick={() => void load()}>Retry Training Sheets</Button>} />
      ) : (<>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Training Sheet library summary">
        <div className="rounded-lg border border-navy-200 bg-white p-3"><div className="text-xs text-navy-600">Training Sheets</div><div className="text-xl font-bold text-navy-900">{rows.length}</div></div>
        <div className="rounded-lg border border-navy-200 bg-white p-3"><div className="text-xs text-navy-600">Open</div><div className="text-xl font-bold text-navy-900">{openSheetCount}</div><div className="text-xs text-navy-500">Draft or in progress</div></div>
        <div className="col-span-2 rounded-lg border border-navy-200 bg-white p-3 sm:col-span-1"><div className="text-xs text-navy-600">Need action</div><div className={`text-xl font-bold ${actionNeededCount ? "text-amber-700" : "text-navy-900"}`}>{actionNeededCount}</div><div className="text-xs text-navy-500">Closeout, approval, or RMS</div></div>
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {setup?.canCreate ? <Button onClick={() => openTraining(false)}>Create Training Sheet</Button> : null}
        {setup?.canCreate ? <Button variant="secondary" className="hidden md:inline-flex" onClick={() => openTraining(true)}>Quick Training</Button> : null}
        {setup?.canCreate ? <div className="flex flex-wrap items-center gap-2"><Select aria-label="Select FireOpsSim drill" value={fireOpsId} onChange={e => setFireOpsId(e.target.value)}><option value="">Choose FireOpsSim drill…</option>{fireOpsCatalog.drills.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</Select><Button disabled={!fireOpsId || !fireOpsReady} onClick={() => importFireOps(fireOpsId)}>Import drill</Button></div> : null}
        {setup?.canCreate ? <Link href="/training-sheet-templates" className="inline-flex min-h-11 items-center rounded-md border border-navy-200 px-4 text-sm font-semibold text-navy-900">Manage templates</Link> : null}
      </div>
      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_190px_210px]">
        <Input aria-label="Search training events" placeholder="Search class or training sheet…" value={search} onChange={(event) => setSearch(event.target.value)} />
        <Select aria-label="Sort training events by date" value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </Select>
        <Select aria-label="Filter training sheet status" value={sheetFilter} onChange={(event) => setSheetFilter(event.target.value)}>
          <option value="all">All training sheets</option>
          <option value="complete">Completed</option>
          <option value="pending">Not completed</option>
          <option value="approved">Instructor approved</option>
          <option value="rms-needed">RMS actions needed</option>
          <option value="rms-entered">Entered into RMS</option>
        </Select>
      </div>
      <div className="mb-2 text-xs text-navy-600" aria-live="polite">Showing {visibleRows.length} of {rows.length} Training Sheets</div>
      <p className="mb-3 text-xs text-navy-600">Training completed, instructor approved, and entered into RMS are separate milestones. Only the RMS entry confirms the department’s official RMS record.</p>
      {rows.length === 0 ? (
        <EmptyState title={setup?.canCreate ? "Create your first Training Sheet" : "No Training Sheets yet"} body={setup?.canCreate ? "Start a class, drill, or attendance record. Add a checklist only when skills need to be evaluated." : "There are no Training Sheets available to you."} action={setup?.canCreate ? <Button onClick={() => openTraining(false)}>Create Training Sheet</Button> : undefined} />
      ) : visibleRows.length === 0 ? (
        <EmptyState title="No matching Training Sheets" body="Try a different search or status filter." action={<Button variant="secondary" onClick={() => { setSearch(""); setSheetFilter("all"); }}>Clear filters</Button>} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {visibleRows.map((row) => {
            const needsAction = row.status !== "CANCELLED" && (row.status !== "COMPLETE" || !row.instructorApprovedAt || row.rmsStatus !== "RMS_ENTERED");
            return <article key={row.id} className="rounded-lg border border-navy-200 bg-white p-5 hover:border-navy-300 hover:shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <Link href={`/classes/${row.id}`} className="min-w-0 flex-1 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-fire">
                  <div className="text-lg font-bold text-navy-950">{row.title}</div>
                  <div className="mt-1 text-xs text-navy-500">{formatDate(row.startsAt)} · {row.trainingCategory.replaceAll("_", " ")}{row.location ? ` · ${row.location}` : ""}</div>
                </Link>
                <Badge tone={row.status === "COMPLETE" ? "current" : row.status === "ACTIVE" ? "info" : row.status === "CANCELLED" ? "neutral" : "warn"}>{row.status === "COMPLETE" ? "Completed" : row.status === "ACTIVE" ? "In progress" : row.status === "DRAFT" ? "Draft" : row.status === "CANCELLED" ? "Cancelled" : row.status}</Badge>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-navy-50 p-3 text-center">
                <div><div className="font-bold text-navy-950">{row.rosterCount}</div><div className="text-[11px] text-navy-500">Roster</div></div>
                <div><div className="font-bold text-navy-950">{row.completeCount}</div><div className="text-[11px] text-navy-500">Ready</div></div>
                <div><div className={`font-bold ${row.rosterCount - row.completeCount > 0 ? "text-amber-700" : "text-navy-950"}`}>{Math.max(0, row.rosterCount - row.completeCount)}</div><div className="text-[11px] text-navy-500">Need results</div></div>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <div className={`rounded-md border p-2 text-xs ${row.status === "COMPLETE" ? "border-green-200 bg-green-50 text-green-900" : "border-navy-200 text-navy-700"}`}><div className="font-bold">1 · Training</div><div>{row.status === "COMPLETE" ? "Completed" : "Not completed"}</div></div>
                <div className={`rounded-md border p-2 text-xs ${row.instructorApprovedAt ? "border-green-200 bg-green-50 text-green-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}><div className="font-bold">2 · Instructor</div><div>{row.instructorApprovedAt ? "Approved" : "Approval needed"}</div></div>
                <div className={`rounded-md border p-2 text-xs ${row.rmsStatus === "RMS_ENTERED" ? "border-green-200 bg-green-50 text-green-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}><div className="font-bold">3 · RMS</div><div>{row.rmsStatus === "RMS_ENTERED" ? "Entered" : "Not entered"}</div></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-navy-500">
                <span>{row.checklistTitle || "Attendance-only sheet"}</span>
                {row.checklistVersion ? <span>v{row.checklistVersion}</span> : null}
                {row.creditHours > 0 ? <span>{row.creditHours} training hr</span> : null}
                {row.proctors.length ? <span>{row.proctors.join(", ")}</span> : null}
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-navy-100 pt-3">
                <Link href={`/classes/${row.id}`} className="inline-flex min-h-10 items-center rounded-md bg-fire px-3 text-sm font-semibold text-white">{sheetAction(row)}</Link>
                <Link href={`/reports/class-training-sheet/${row.id}`} className="inline-flex min-h-10 items-center rounded-md border border-navy-200 px-3 text-sm font-semibold text-navy-900">Print / RMS sheet</Link>
                {needsAction ? <span className="text-xs font-semibold text-amber-700">Needs action</span> : <span className="text-xs font-semibold text-green-700">Record complete</span>}
                {canManage && cleanup.trainingSheets.some((item) => item.id === row.id) ? <TrainingRecordDeleteButton id={row.id} title={row.title} type="TRAINING_SHEET" detail="This unfinished Training Sheet has no attendance or evaluation results." onRemoved={() => { setRows((current) => current.filter((item) => item.id !== row.id)); void refreshCleanup(); }} /> : null}
              </div>
            </article>;
          })}
        </div>
      )}

      </>)}
      <Modal open={open} title={quickMode ? "Quick training — field entry" : "Create digital training sheet"} onClose={() => setOpen(false)} wide={!quickMode || showQuickSetup}>
        <form onSubmit={create} className="space-y-5">
          {sourceAssignments ? (
            <div className="rounded-lg border border-navy-200 bg-white p-3" aria-label="Source Task Book assignment review">
              <h3 className="font-semibold text-navy-900">Source Task Book progress</h3>
              <p className="mt-1 text-sm text-navy-600">{sourceAssignments.length} assigned member records · {sourceAssignments.filter((item) => item.status === "COMPLETE").length} complete. Progress is for reference only, not imported evaluations or attendance.</p>
              <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-sm">
                {sourceAssignments.slice(0, 25).map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-navy-100 py-1"><span>{item.memberName}</span><span>{item.complete}/{item.totalRequired} requirements · {item.pendingApproval} awaiting approval <button type="button" className="ml-2 font-semibold text-fire underline" onClick={() => reviewSourceMember(item.id)} aria-label={`Review signed evaluations for ${item.memberName}`}>Review sign-offs</button></span></li>)}
              </ul>
              {sourceDetailBusy ? <p className="mt-2 text-sm">Loading signed evaluations…</p> : null}
              {sourceDetailError ? <p role="alert" className="mt-2 text-sm text-warn">{sourceDetailError}</p> : null}
              {selectedSourceDetail ? <div className="mt-3 rounded-md border border-navy-200 p-3">
                <h4 className="font-semibold">Signed evaluation records</h4>
                <p className="text-xs text-navy-500">Read-only source evidence for {sourceAssignments.find((item) => item.id === selectedSourceMember)?.memberName}. These records are not yet imported into the Training Sheet.</p>
                <ul className="mt-2 max-h-48 space-y-2 overflow-y-auto">
                  {selectedSourceDetail.sections.flatMap((section) => section.requirements).filter((req) => req.completion?.signOffs?.length).map((req) =>
                    <li key={req.id} className="border-b border-navy-100 pb-2"><span className="font-medium">{req.title}</span>
                      {req.completion?.signOffs?.map((sign) => <div key={sign.id} className="text-xs text-navy-600">{sign.result} · {sign.evaluatorName} · {new Date(sign.signedAt).toLocaleDateString()} · {sign.approvalLevel}</div>)}
                    </li>)}
                </ul>
              </div> : null}
              {sourceAssignments.length > 25 ? <p className="mt-2 text-xs text-navy-500">Showing first 25 members.</p> : null}
            </div>
          ) : null}
          {sourceAssignmentError ? <p role="alert" className="text-sm text-warn">{sourceAssignmentError}</p> : null}
          {new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).has("sourceTaskBookId") ? (
            <div className="rounded-lg border border-navy-200 bg-navy-50 p-3 text-sm text-navy-800" role="note">Linked Task Book reference. This pre-fills the title and source reference only. Attendance, signed evaluations, and hours are not automatically transferred; verify them before saving.</div>
          ) : null}
          {quickMode ? <div className="rounded-lg border border-fire/30 bg-fire-soft p-4"><div className="font-semibold text-navy-900">Quick Training Sheet</div><p className="mt-1 text-sm text-navy-600">Save a draft with a title and start time. Add the roster and proctor before approval. QR sign-in is off unless you turn it on.</p></div> : null}
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Training title"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Fire Academy Skills Day 4" required /></Field>
            <Field label="Training date and start time"><Input type="datetime-local" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} required /></Field>
          </div>
          {quickMode ? <button type="button" className="w-full rounded-lg border border-navy-200 p-3 text-left text-sm font-semibold" aria-expanded={showQuickSetup} aria-controls="training-create-setup" onClick={() => setShowQuickSetup((value) => !value)}>{showQuickSetup ? "Hide optional setup" : "Add details now (optional)"}</button> : null}
          <div id="training-create-setup" hidden={quickMode && !showQuickSetup} className="space-y-5">
          {fireCeMode ? <section aria-label="Continuing education credit categories" className="space-y-3 rounded-lg border border-navy-200 p-4">
            <h3 className="text-lg font-bold">Continuing education credit categories</h3>
            <p className="text-sm text-navy-600">Assign hours to the categories saved in this template. Total CE hours update automatically.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.entries(fireCredits).map(([category, hours]) => <Field key={category} label={category}>
                <Input aria-label={`${category} credit hours`} type="number" min="0" max="24" step="0.25" value={hours || ""} placeholder="0" onChange={(event) => {
                  const value = event.target.value === "" ? 0 : Number(event.target.value);
                  setFireCredits((current) => ({ ...current, [category]: Number.isFinite(value) && value >= 0 ? value : 0 }));
                }} />
              </Field>)}
            </div>
            <div className="font-bold">Total CE credit: {Object.values(fireCredits).reduce((sum, hours) => sum + hours, 0).toFixed(2)} hours</div>
          </section> : null}
          {showAdvancedSetup ? <label className="flex min-h-12 items-center gap-3 rounded-lg border border-navy-200 p-3 font-semibold">
            <input type="checkbox" checked={emsCeMode} onChange={(event) => {
              setEmsCeMode(event.target.checked);
              if (event.target.checked) setForm((current) => ({ ...current, classType: "EMS", trainingCategory: "EMS", selfRegistration: quickMode ? current.selfRegistration : true }));
            }} />
            EMS Continuing Education Training Sheet
          </label> : null}
          {emsCeMode ? <section aria-label="EMS continuing education credits" className="space-y-3 rounded-lg border border-navy-200 p-4">
            <h3 className="text-lg font-bold">EMS credit categories</h3>
            <p className="text-sm text-navy-600">Assign hours to one or more topics. Only nonzero categories appear on the saved sheet. Credit hours total automatically.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {Object.keys(EMS_CE_CATEGORIES).map((category) => <Field key={category} label={category}>
                <Input aria-label={`${category} credit hours`} type="number" min="0" max="24" step="0.25" value={emsCredits[category] ?? ""} placeholder="0" onChange={(event) => {
                  const value = event.target.value === "" ? 0 : Number(event.target.value);
                  setEmsCredits((current) => ({ ...current, [category]: Number.isFinite(value) && value >= 0 ? value : 0 }));
                }} />
              </Field>)}
            </div>
            <div className="font-bold">Total EMS CE credit: {Object.values(emsCredits).reduce((sum, hours) => sum + hours, 0).toFixed(2)} hours</div>
          </section> : null}
          <section className="rounded-lg border border-navy-200 p-4 space-y-3">
            <h3 className="font-bold">Start from a training template (optional)</h3>
            <p className="text-sm text-navy-600">Templates you save in the Training Sheet Library appear here. Leave the topic set to all topics to see every template.</p>
            {templateLoadError ? <p role="alert" className="text-sm text-warn">{templateLoadError} <button type="button" className="font-semibold underline" onClick={() => void refreshTemplates()}>Try again</button></p> : null}
            <Field label="Topic"><Select value={templateCategory} onChange={(event) => {
              const topic = event.target.value;
              const category = ({ EMS: "EMS", FIRE: "COMPANY", HAZMAT: "HAZMAT", DRIVER: "DRIVER", CPR: "EMS", OFFICER: "OFFICER", FACILITY: "FACILITY", OTHER: "OTHER" } as Record<string, string>)[topic] || "COMPANY";
              setTemplateCategory(topic); setSelectedTemplateId(""); setSelectedGradingComponentId(""); setSelectedCeComponentId(""); setSelectedCeGroupName(""); setComponentCeCredits({});
              setForm((current) => ({ ...current, trainingCategory: category, checklistVersionId: "" }));
              setEmsCeMode(false); setEmsCredits({}); setFireCeMode(false); setFireCredits({});
            }}>
              <option value="">All topics</option>
              <option value="EMS">EMS</option><option value="FIRE">Fire</option><option value="HAZMAT">HazMat</option><option value="DRIVER">Driver Operator</option><option value="CPR">CPR</option><option value="OFFICER">Officer</option><option value="FACILITY">Facility</option><option value="OTHER">Other</option>
            </Select></Field>
            <Field label="Department training template"><Select value={selectedTemplateId} onChange={(event) => applyTemplate(event.target.value)}><option value="">{templatesLoading ? "Loading templates…" : "Blank sheet"}</option>{templates.filter((item) => (!templateCategory || (item.topic || "OTHER") === templateCategory) || item.id === selectedTemplateId).sort((a, b) => a.name.localeCompare(b.name)).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.topic || "Other"}</option>)}</Select></Field>
            {!templatesLoading && !templateLoadError && templates.length === 0 ? <p className="text-sm text-navy-600">No active templates yet. Create and save one in the <Link href="/training-sheet-templates" className="font-semibold text-fire underline">Training Sheet Library</Link>, then reopen this list.</p> : null}
            <p className="text-xs text-navy-600">A class package can prefill the complete setup. You can add students now or let them scan the QR code after creation.</p>
          </section>
          <section className="rounded-lg border border-navy-200 p-4 space-y-3">
            <h3 className="font-semibold">Add reusable components (optional)</h3>
            <p className="text-xs text-navy-600">Choose a saved training system or CE category set for this sheet. Published skill checklists can be selected in the checklist section. These selections are copied into the new training record.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Training system"><Select value={selectedGradingComponentId} onChange={(event) => setSelectedGradingComponentId(event.target.value)}><option value="">Use class package or sheet settings</option>{components.filter((item) => item.kind === "GRADING").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
              <Field label="CE category set"><Select value={selectedCeComponentId} onChange={(event) => applyCeComponent(event.target.value)}><option value="">No saved CE categories</option>{components.filter((item) => item.kind === "EMS_CE_LIST").map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select></Field>
            </div>
            {selectedCeComponentId ? (() => {
              const selectedSet = components.find((item) => item.id === selectedCeComponentId && item.kind === "EMS_CE_LIST");
              const groups = selectedSet?.data.ceGroups || (selectedSet?.data.ceCredits?.length ? [{ id: "legacy-ems", name: "EMS", categories: selectedSet.data.ceCredits.map((item) => item.category) }] : []);
              return <div className="mt-3 space-y-3 rounded-lg border border-navy-200 p-3"><Field label="CE group"><Select value={selectedCeGroupName} onChange={(event) => applyCeGroup(event.target.value)}>{groups.map((group) => <option key={group.id} value={group.name}>{group.name}</option>)}</Select></Field><p className="text-sm text-navy-600">Enter CE hours for the categories that apply. Group and category names are saved with the class record for RMS entry.</p><div className="grid gap-3 sm:grid-cols-2">{Object.entries(componentCeCredits).map(([category, hours]) => <Field key={category} label={category}><Input type="number" min="0" max="24" step="0.25" value={hours || ""} placeholder="0" onChange={(event) => setComponentCeCredits((current) => ({ ...current, [category]: event.target.value ? Number(event.target.value) : 0 }))} /></Field>)}</div><p className="font-semibold">Total CE: {componentCeTotal.toFixed(2)} hours</p></div>;
            })() : null}
          </section>
          <button type="button" className="w-full rounded-lg border border-navy-200 p-3 text-left text-sm font-semibold" onClick={() => setShowAdvancedSetup((value) => !value)}>{showAdvancedSetup ? "− Hide" : "+ Show"} advanced setup (codes, hours, proctors and objectives)</button>
          {setup?.requiredFields?.length ? <div className="rounded-lg border border-info/30 bg-info/5 p-4 text-sm"><span className="font-semibold">RMS-ready record:</span> department-required RMS fields are validated when the instructor finishes the training sheet, not before teaching.</div> : null}
          <div className="grid gap-4 md:grid-cols-2">
            {showAdvancedSetup ? <Field label="Class type">
              <Select value={form.classType} onChange={(e) => setForm({ ...form, classType: e.target.value })}>
                <option value="GENERAL">General skills class</option>
                <option value="FIRE_ACADEMY">Fire academy testing</option>
                <option value="CPR">CPR class</option>
                <option value="EMS">EMS skills testing</option>
              </Select>
            </Field> : null}
            {showAdvancedSetup ? <Field label="Training-hours category">
              <Select value={form.trainingCategory} onChange={(e) => setForm({ ...form, trainingCategory: e.target.value })}>
                <option value="COMPANY">Company training</option>
                <option value="FACILITY">Facility training</option>
                <option value="HAZMAT">HazMat</option>
                <option value="DRIVER">Driver / apparatus</option>
                <option value="OFFICER">Officer development</option>
                <option value="EMS">EMS</option>
                <option value="OTHER">Other</option>
              </Select>
            </Field> : null}
            {showAdvancedSetup ? <Field label="Credit hours" hint="Leave blank to use the time between Starts and Ends.">
              <Input type="number" min="0" max="24" step="0.25" value={selectedCeComponentId ? String(componentCeTotal) : emsCeMode ? String(Object.values(emsCredits).reduce((sum, hours) => sum + hours, 0)) : form.creditHours} disabled={Boolean(selectedCeComponentId) || emsCeMode} onChange={(e) => setForm({ ...form, creditHours: e.target.value })} placeholder="2.0" />
            </Field> : null}
            {(showChecklistSetup || Boolean(form.checklistVersionId)) ? <Field label="Skills checklist" hint="Optional. Leave blank for attendance-only training such as company drills or classroom training.">
              <Select value={form.checklistVersionId} onChange={(e) => setForm({ ...form, checklistVersionId: e.target.value })}>
                <option value="">No checklist — attendance/training record only</option>
                {setup?.checklists.map((item) => <option key={item.id} value={item.id}>{item.title} v{item.version} · {item.skillCount} skills</option>)}
              </Select>
            </Field> : null}
            <Field label="Location"><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Station, classroom, or training site" /></Field>
            {showAdvancedSetup ? <Field label="Ends (finish after teaching)"><Input type="datetime-local" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></Field> : null}
          </div>
          {showAdvancedSetup ? <Field label="Optional preparation notes" hint="Use this for topic, objectives, drill description, or information that would normally appear on the paper training sheet.">
            <TextArea rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Topic, objectives, skills covered, instructor notes…" />
          </Field> : null}
          <label className="flex min-h-11 items-center gap-3 rounded-lg border border-navy-200 p-3 text-sm font-semibold"><input type="checkbox" checked={showChecklistSetup} onChange={(event) => setShowChecklistSetup(event.target.checked)} /> Add a skills checklist now (optional)</label>
          <label className="flex min-h-11 items-center gap-3 rounded-lg border border-navy-200 p-3 text-sm font-semibold"><input type="checkbox" checked={showRosterSetup} onChange={(event) => setShowRosterSetup(event.target.checked)} /> Select department members now (optional)</label>
          {showRosterSetup ? <h3 className="font-bold">Add participants</h3> : null}
          <label className="flex min-h-12 items-center gap-3 rounded-lg border border-fire/30 bg-fire-soft p-4 text-sm font-semibold">
            <input type="checkbox" checked={form.selfRegistration} onChange={(event) => setForm({ ...form, selfRegistration: event.target.checked })} />
            Enable QR sign-in (print or display QR from the sheet after creation)
          </label>
          {showRosterSetup || showAdvancedSetup ? <div className={`grid gap-5 ${quickMode ? "" : "md:grid-cols-2"}`}>
            <Field label={`Roster (${form.membershipIds.length})`} hint={form.selfRegistration ? "Optional: pre-add department members." : "Select students or enable QR registration."}>
              <div className="max-h-64 space-y-1 overflow-auto rounded-md border border-navy-200 p-2">
                {setup?.members.map((member) => (
                  <label key={member.id} className="flex min-h-11 items-center gap-3 rounded px-2 hover:bg-navy-50">
                    <input type="checkbox" checked={form.membershipIds.includes(member.id)} onChange={() => toggle("membershipIds", member.id)} />
                    <span>{member.name}{member.rank ? ` · ${member.rank}` : ""}</span>
                  </label>
                ))}
              </div>
            </Field>
            {showAdvancedSetup ? <Field label={`Proctors (${form.proctorUserIds.length})`} hint="Evaluators see only classes to which they are assigned.">
              <div className="max-h-64 space-y-1 overflow-auto rounded-md border border-navy-200 p-2">
                {setup?.proctors.map((proctor) => (
                  <label key={proctor.userId} className="flex min-h-11 items-center gap-3 rounded px-2 hover:bg-navy-50">
                    <input type="checkbox" checked={form.proctorUserIds.includes(proctor.userId)} onChange={() => toggle("proctorUserIds", proctor.userId)} />
                    <span>{proctor.name} · {proctor.role.toLowerCase().replaceAll("_", " ")}</span>
                  </label>
                ))}
              </div>
            </Field> : null}
          </div> : null}
          {showAdvancedSetup ? <section className="rounded-lg border border-navy-200 p-4 space-y-3">
            <h3 className="font-bold">Stations and assigned proctors</h3>
            <p className="text-sm text-navy-600">Select checklists for this class and assign an authorized proctor to each station. Each station keeps its own skill results.</p>
            <div className="max-h-56 space-y-1 overflow-auto rounded-md border border-navy-200 p-2">
              {setup?.checklists.map((item) => <label key={item.id} className="flex min-h-11 items-center gap-3 px-2">
                <input type="checkbox" checked={stationChecklistIds.includes(item.id)} onChange={(event) => {
                  setStationChecklistIds((current) => event.target.checked ? [...current, item.id] : current.filter((id) => id !== item.id));
                  if (event.target.checked && form.proctorUserIds[0]) setStationProctors((current) => ({ ...current, [item.id]: current[item.id] || form.proctorUserIds[0] }));
                }} />
                <span className="flex-1">{item.title} v{item.version} · {item.skillCount} skills</span>
                {stationChecklistIds.includes(item.id) ? <Select aria-label={`Proctor for ${item.title}`} value={stationProctors[item.id] || form.proctorUserIds[0] || ""} onChange={(event) => setStationProctors((current) => ({ ...current, [item.id]: event.target.value }))}>
                  <option value="">Choose proctor</option>{setup?.proctors.map((person) => <option key={person.userId} value={person.userId}>{person.name}</option>)}
                </Select> : null}
              </label>)}
            </div>
          </section> : null}
          <p className="text-sm text-navy-600">After creation: add members or outside students, or display the QR code to register. Teach, take attendance and evaluate skills. Finish documentation and explicitly mark Entered into RMS to clear Needs Attention.</p>
          </div>
          {createError ? <p id="training-sheet-create-error" role="alert" className="rounded-md border border-danger/30 bg-danger-soft p-3 text-sm font-medium text-danger">{createError}</p> : null}
          <Button type="submit" className={quickMode ? "w-full min-h-12" : undefined} disabled={busy} aria-describedby={createError ? "training-sheet-create-error" : undefined}>{busy ? "Creating…" : quickMode ? "Create quick draft" : form.selfRegistration ? "Create & show QR code" : "Create training sheet"}</Button>
        </form>
      </Modal>
    </div>
  );
}
