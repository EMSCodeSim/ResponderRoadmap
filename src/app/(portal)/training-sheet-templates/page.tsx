"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { getPrebuiltTrainingSystem, PREBUILT_TRAINING_SYSTEMS } from "@/lib/training-systems";
import { Badge, Button, Card, Field, Flash, Input, PageHeader, Select, TextArea } from "@/components/ui";

type CustomField = { id: string; label: string; type: string; required: boolean; appliesTo?: "ROSTER" | "RESULT"; description?: string };
type TrainingSystem = { id: string; kind: "GRADING" | "EMS_CE_LIST"; name: string; data: { gradingConfig?: Partial<GradingConfig>; customFields?: CustomField[]; ceGroups?: Array<{ name: string; categories: string[] }> } };
type CEAllocation = { category: string; hours: number };
type GradingConfig = { writtenTestEnabled: boolean; writtenTestPassPercent: number | null; ccfEnabled: boolean; ccfPassPercent: number | null; rmsEntryCategories: string[]; customTopicLabel: string; customClassTypeLabel: string; customTrainingCategoryLabel: string };
const TEMPLATE_TOPICS = ["EMS", "FIRE", "HAZMAT", "DRIVER", "CPR", "OFFICER", "FACILITY", "OTHER"];
const TOPIC_LABELS: Record<string, string> = { EMS: "EMS", FIRE: "Fire", HAZMAT: "HazMat", DRIVER: "Driver Operator", CPR: "CPR", OFFICER: "Officer", FACILITY: "Facility", OTHER: "Other" };
const TOPIC_ORDER = ["EMS", "FIRE", "HAZMAT", "DRIVER", "CPR", "OFFICER", "FACILITY", "OTHER"];
type Template = {
  customFields: CustomField[];
  id: string;
  name: string;
  defaultTitle: string;
  classType: string;
  trainingCategory: string;
  topic: string;
  gradingConfig: GradingConfig;
  ceCredits: CEAllocation[];
  creditHours: number;
  checklistVersionId: string | null;
  location: string;
  notes: string;
  selfRegistration: boolean;
  proctorUserIds: string[];
  archived: boolean;
  updatedAt?: string;
  revision?: number;
};

type Setup = {
  checklists: Array<{ id: string; title: string; version: string; skillCount: number }>;
  proctors: Array<{ userId: string; name: string; role: string }>;
};

const blank = {
  name: "",
  defaultTitle: "",
  classType: "GENERAL",
  trainingCategory: "COMPANY",
  topic: "FIRE",
  gradingConfig: { writtenTestEnabled: false, writtenTestPassPercent: null, ccfEnabled: false, ccfPassPercent: null, rmsEntryCategories: [], customTopicLabel: "", customClassTypeLabel: "", customTrainingCategoryLabel: "" } as GradingConfig,
  ceCredits: [] as CEAllocation[],
  creditHours: 0,
  checklistVersionId: "",
  location: "",
  notes: "",
  customFields: [] as CustomField[],
  selfRegistration: false,
  proctorUserIds: [] as string[],
};

export default function TrainingSheetTemplatesPage() {
  const [aiRole,setAiRole] = useState<string | null>(null);
  const [aiPrompt,setAiPrompt] = useState("");
  const [aiBusy,setAiBusy] = useState(false);
  useEffect(()=>{api<{role:string|null}>("auth/me").then(s=>setAiRole(s.role)).catch(()=>setAiRole(null));},[]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [trainingSystems, setTrainingSystems] = useState<TrainingSystem[]>([]);
  const [selectedTrainingSystemId, setSelectedTrainingSystemId] = useState("");
  const [ceSystems, setCeSystems] = useState<TrainingSystem[]>([]);
  const [selectedCeSystemId, setSelectedCeSystemId] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [form, setForm] = useState(blank);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [librarySearch, setLibrarySearch] = useState("");
  const [libraryFilter, setLibraryFilter] = useState("ALL");
  const [topicFilter, setTopicFilter] = useState("ALL");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pageView, setPageView] = useState<"LIBRARY" | "BUILDER">("LIBRARY");

  async function load() {
    const query = showArchived ? "?archived=all" : "";
    const [rows, options, systems] = await Promise.all([
      api<Template[]>("training-sheet-templates" + query),
      api<Setup>("classes/setup"),
      api<TrainingSystem[]>("training-sheet-components"),
    ]);
    setTemplates(rows);
    setSetup(options);
    setTrainingSystems(systems.filter((item) => item.kind === "GRADING"));
    setCeSystems(systems.filter((item) => item.kind === "EMS_CE_LIST"));
  }

  useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "Unable to load templates."));
  }, [showArchived]);

  function reset() {
    setEditingId(null);
    setSelectedTrainingSystemId("");
    setSelectedCeSystemId("");
    setForm(blank);
    setPageView("LIBRARY");
  }

  function edit(item: Template) {
    setEditingId(item.id);
    setSelectedTrainingSystemId("");
    setSelectedCeSystemId("");
    setForm({
      name: item.name,
      defaultTitle: item.defaultTitle,
      classType: item.gradingConfig?.customClassTypeLabel ? "CUSTOM" : item.classType,
      trainingCategory: item.gradingConfig?.customTrainingCategoryLabel ? "CUSTOM" : item.trainingCategory,
      topic: item.gradingConfig?.customTopicLabel ? "CUSTOM" : item.topic || "OTHER",
      gradingConfig: { ...blank.gradingConfig, ...(item.gradingConfig || {}) },
      ceCredits: item.ceCredits || [],
      creditHours: item.creditHours,
      checklistVersionId: item.checklistVersionId || "",
      location: item.location,
      notes: item.notes,
      customFields: item.customFields || [],
      selfRegistration: item.selfRegistration,
      proctorUserIds: item.proctorUserIds,
    });
    setMessage(null);
    setPageView("BUILDER");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function applyTrainingSystem(id: string) {
    setSelectedTrainingSystemId(id);
    if (id.startsWith("prebuilt:")) {
      const system = getPrebuiltTrainingSystem(id.slice("prebuilt:".length));
      if (!system) return;
      setForm((current) => ({
        ...current,
        gradingConfig: { ...current.gradingConfig, ...system.gradingConfig },
        customFields: system.customFields.map((field) => ({ ...field, appliesTo: "RESULT" })),
      }));
      return;
    }
    const system = trainingSystems.find((item) => item.id === id);
    if (!system) return;
    const grades = system.data.gradingConfig || {};
    setForm((current) => ({
      ...current,
      gradingConfig: { ...current.gradingConfig, ...grades },
      customFields: system.data.customFields?.map((field) => ({ ...field, appliesTo: "RESULT" })) || [],
    }));
  }

  function applyCeSystem(id: string) {
    setSelectedCeSystemId(id);
    const component = ceSystems.find((item) => item.id === id);
    if (!component) return;
    const categories = Array.from(new Set((component.data.ceGroups || []).flatMap((group) => group.categories || []).map((category) => category.trim()).filter(Boolean)));
    setForm((current) => ({
      ...current,
      ceCredits: categories.map((category) => ({ category, hours: current.ceCredits.find((item) => item.category === category)?.hours || 0 })),
    }));
  }

  async function generateAiDraft() {
    if (aiBusy || busy || aiPrompt.trim().length < 10) return;
    if (!window.confirm("Load a new AI draft into the editor? Unsaved edits will be replaced; saved templates will not change.")) return;
    setAiBusy(true); setError(null); setMessage(null);
    try {
      const draft = await api<Pick<typeof blank,"name"|"defaultTitle"|"topic"|"trainingCategory"|"classType"|"creditHours"|"notes">>("training-sheet-templates/ai/draft",{method:"POST",body:JSON.stringify({kind:"SHEET",prompt:aiPrompt})});
      setEditingId(null);
      setSelectedTrainingSystemId(""); setSelectedCeSystemId(""); setForm({...blank,...draft}); setPageView("BUILDER");
      setMessage("AI draft loaded. Review and edit all fields before manually saving. Nothing has been saved.");
    } catch(e) { setError(e instanceof Error ? e.message : "Unable to generate draft."); }
    finally { setAiBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) {
      setError("Add a template name before saving.");
      return;
    }
    if ((form.gradingConfig.writtenTestEnabled && form.gradingConfig.writtenTestPassPercent == null) || (form.gradingConfig.ccfEnabled && form.gradingConfig.ccfPassPercent == null)) {
      setError("Set a passing score for each enabled grade before saving.");
      return;
    }
    if (form.classType === "CPR" && !form.checklistVersionId) {
      setError("Select a published CPR skills checklist before saving the CPR training package.");
      return;
    }
    if (form.ceCredits.some((item) => !item.category.trim())) {
      setError("Name every selected credit category or remove the empty category.");
      return;
    }
    if (allocatedHours > 24) {
      setError("Credit category allocations cannot exceed 24 hours.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await api("training-sheet-templates" + (editingId ? "/" + editingId : ""), {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({ ...form, defaultTitle: form.defaultTitle.trim() || form.name.trim(), topic: form.topic === "CUSTOM" ? "OTHER" : form.topic, classType: form.classType === "CUSTOM" ? "GENERAL" : form.classType, trainingCategory: form.trainingCategory === "CUSTOM" ? "OTHER" : form.trainingCategory }),
      });
      await load();
      setMessage(editingId ? "Template updated." : "Template saved.");
      reset();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to save this template.");
    } finally {
      setBusy(false);
    }
  }

  async function archive(item: Template) {
    setError(null);
    setMessage(null);
    try {
      if (item.archived) {
        await api("training-sheet-templates/" + item.id, {
          method: "PATCH",
          body: JSON.stringify({ archived: false }),
        });
      } else {
        await api("training-sheet-templates/" + item.id + "/archive", { method: "POST" });
      }
      await load();
      setMessage(item.archived ? "Template restored." : "Template archived. Existing training sheets are unchanged.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to update this template.");
    }
  }

  const visibleTemplates = templates.filter((item) => {
    const kind = item.checklistVersionId ? "SKILLS" : "ATTENDANCE";
    const term = librarySearch.trim().toLowerCase();
    return (libraryFilter === "ALL" || libraryFilter === kind) &&
      (topicFilter === "ALL" || item.topic === topicFilter) &&
      (!term || [item.name, item.defaultTitle, item.notes, item.trainingCategory, item.topic].some((value) => value.toLowerCase().includes(term)));
  });
  const groupedTemplates = TOPIC_ORDER.map((topic) => ({
    topic,
    items: visibleTemplates.filter((item) => (item.topic || "OTHER") === topic).sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((group) => group.items.length > 0);

  function duplicate(item: Template) {
    setEditingId(null);
    setForm({
      name: item.name + " copy", defaultTitle: item.defaultTitle, classType: item.gradingConfig?.customClassTypeLabel ? "CUSTOM" : item.classType,
      trainingCategory: item.gradingConfig?.customTrainingCategoryLabel ? "CUSTOM" : item.trainingCategory, topic: item.gradingConfig?.customTopicLabel ? "CUSTOM" : item.topic || "OTHER",
      gradingConfig: { ...blank.gradingConfig, ...(item.gradingConfig || {}) }, ceCredits: item.ceCredits || [],
      creditHours: item.creditHours, checklistVersionId: item.checklistVersionId || "",
      location: item.location, notes: item.notes, customFields: item.customFields || [],
      selfRegistration: item.selfRegistration, proctorUserIds: item.proctorUserIds,
    });
    setPageView("BUILDER");
    setError(null);
    setMessage("Template copied. Give the copy a unique name, review it, then save.");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const selectedChecklist = setup?.checklists.find((item) => item.id === form.checklistVersionId);
  const allocatedHours = form.ceCredits.reduce((sum, item) => sum + item.hours, 0);
  const validationWarnings = [
    !form.name.trim() ? "Add a template name." : "",
    form.classType === "CPR" && !form.checklistVersionId ? "CPR templates require a published checklist." : "",
    form.ceCredits.some((item) => !item.category.trim()) ? "Name every selected credit category or remove the empty category." : "",
    allocatedHours > 24 ? "Credit category allocations cannot exceed 24 hours." : "",
    form.gradingConfig.writtenTestEnabled && form.gradingConfig.writtenTestPassPercent == null ? "Set the written test passing score." : "",
    form.gradingConfig.ccfEnabled && form.gradingConfig.ccfPassPercent == null ? "Set the CCF passing score." : "",
    form.customFields.some((field) => !field.label.trim()) ? "Name every custom grade or student field." : "",
    form.gradingConfig.rmsEntryCategories.some((category) => !category.trim()) ? "Name every RMS entry category or remove the empty row." : "",
    form.topic === "CUSTOM" && !form.gradingConfig.customTopicLabel.trim() ? "Enter the custom template topic." : "",
    form.classType === "CUSTOM" && !form.gradingConfig.customClassTypeLabel.trim() ? "Enter the custom training type." : "",
    form.trainingCategory === "CUSTOM" && !form.gradingConfig.customTrainingCategoryLabel.trim() ? "Enter the custom hours category." : "",
    form.customFields.some((field) => /^(written test|test score|ccf)$/i.test(field.label.trim())) ? "A custom field duplicates the built-in written test or CCF score." : "",
    form.checklistVersionId && !selectedChecklist ? "The selected checklist is no longer published." : "",
    form.proctorUserIds.length === 0 ? "No default proctor is selected; the instructor must choose one when creating a sheet." : "",
  ].filter(Boolean);
  function toggleProctor(id: string) {
    setForm((value) => ({
      ...value,
      proctorUserIds: value.proctorUserIds.includes(id)
        ? value.proctorUserIds.filter((item) => item !== id)
        : [...value.proctorUserIds, id],
    }));
  }

  return (
    <div>
      <PageHeader
        kicker="Training delivery"
        title="Training Sheet Library"
        description="Build reusable EMS, fire, and department training sheets once. Select one when creating training to prefill the details, checklist, hours, QR setting, and proctors."
        actions={<div className="flex flex-wrap gap-2"><Link href="/training-sheet-templates/components" className="inline-flex min-h-11 items-center rounded-md border border-navy-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-navy-50">Reusable components</Link><Link href="/classes" className="inline-flex min-h-11 items-center rounded-md border border-navy-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900 hover:bg-navy-50">Back to training</Link></div>}
      />
      <Flash message={error} tone="danger" />
      <Flash message={message} tone="current" />
    {(aiRole === "TRAINING_OFFICER" || aiRole === "DEPARTMENT_ADMINISTRATOR") && <Card className="mb-4 p-4"><h2 className="font-bold">AI Build Template</h2><p className="text-sm">Describe the class, objectives and duration. Do not include personal or patient information. Review all generated content.</p><TextArea aria-label="AI template description" rows={3} maxLength={4000} value={aiPrompt} onChange={e=>setAiPrompt(e.target.value)} disabled={aiBusy}/><Button type="button" disabled={aiBusy || busy || aiPrompt.trim().length < 10} onClick={()=>void generateAiDraft()}>{aiBusy?"Generating…":"Generate editable draft"}</Button></Card>}
      <div className="mb-5 grid gap-3 sm:grid-cols-2">
        <button type="button" onClick={() => setPageView("LIBRARY")} className={"min-h-16 rounded-xl border px-5 py-4 text-left font-bold " + (pageView === "LIBRARY" ? "border-fire bg-fire text-white" : "border-navy-200 bg-white text-navy-900")}><span className="block">Template Library</span><span className={"mt-1 block text-sm font-normal " + (pageView === "LIBRARY" ? "text-white/80" : "text-navy-500")}>Find, use, duplicate, or edit saved templates</span></button>
        <button type="button" onClick={() => { setEditingId(null); setSelectedTrainingSystemId(""); setForm(blank); setPageView("BUILDER"); setError(null); setMessage(null); }} className={"min-h-16 rounded-xl border px-5 py-4 text-left font-bold " + (pageView === "BUILDER" ? "border-fire bg-fire text-white" : "border-navy-200 bg-white text-navy-900")}><span className="block">Create Template</span><span className={"mt-1 block text-sm font-normal " + (pageView === "BUILDER" ? "text-white/80" : "text-navy-500")}>Open the one-page template builder</span></button>
      </div>
      <div>
        {pageView === "BUILDER" ? <Card className="p-5">
          <h2 className="text-lg font-bold text-navy-900">{editingId ? "Edit template" : "Build a template"}</h2>
          <p className="mb-4 mt-1 text-sm text-navy-600">Set up the reusable parts once. Class-specific hours and details can be adjusted when you create each sheet.</p>
          <div className="mb-4 grid gap-2 sm:grid-cols-4" aria-label="Template setup sections">
            {["1. Name & type", "2. Checklist", "3. Grading & CE", "4. Review & defaults"].map((label) => <div key={label} className="rounded-md bg-navy-50 px-3 py-2 text-xs font-semibold text-navy-700">{label}</div>)}
          </div>
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-4">
              <h3 className="font-bold text-navy-900">Topic and title</h3>
              <div className="grid gap-4 md:grid-cols-2">
              <Field label="Template name"><Input required maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Monthly EMS airway lab" /></Field>
              <Field label="Default training sheet title" hint="Optional. If left blank, the template name is used."><Input maxLength={180} value={form.defaultTitle} onChange={(e) => setForm({ ...form, defaultTitle: e.target.value })} placeholder="Same as template name" /></Field>
              <Field label="Template topic">
                <Select value={form.topic} onChange={(e) => {
                  const topic = e.target.value;
                  const category = ({ EMS: "EMS", FIRE: "COMPANY", HAZMAT: "HAZMAT", DRIVER: "DRIVER", CPR: "EMS", OFFICER: "OFFICER", FACILITY: "FACILITY", OTHER: "OTHER", CUSTOM: "CUSTOM" } as Record<string, string>)[topic] || "OTHER";
                  setForm((current) => ({ ...current, topic, trainingCategory: category, gradingConfig: { ...current.gradingConfig, customTopicLabel: topic === "CUSTOM" ? current.gradingConfig.customTopicLabel : "", customTrainingCategoryLabel: topic === "CUSTOM" ? current.gradingConfig.customTrainingCategoryLabel : "" }, ceCredits: topic === current.topic ? current.ceCredits : [], creditHours: topic === current.topic ? current.creditHours : 0 }));
                }}>
                  {TEMPLATE_TOPICS.map((topic) => <option key={topic} value={topic}>{TOPIC_LABELS[topic]}</option>)}
                  <option value="CUSTOM">Custom…</option>
                </Select>
                {form.topic === "CUSTOM" ? <Input className="mt-2" value={form.gradingConfig.customTopicLabel} onChange={(e) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, customTopicLabel: e.target.value } }))} placeholder="Enter custom template topic" /> : null}
              </Field>
              <Field label="Training type">
                <Select value={form.classType} onChange={(e) => setForm((current) => ({ ...current, classType: e.target.value, gradingConfig: { ...current.gradingConfig, customClassTypeLabel: e.target.value === "CUSTOM" ? current.gradingConfig.customClassTypeLabel : "" } }))}>
                  <option value="GENERAL">General training</option>
                  <option value="FIRE_ACADEMY">Fire academy testing</option>
                  <option value="CPR">CPR</option><option value="EMS">EMS skills testing</option>
                  <option value="CUSTOM">Custom…</option>
                </Select>
                {form.classType === "CUSTOM" ? <Input className="mt-2" value={form.gradingConfig.customClassTypeLabel} onChange={(e) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, customClassTypeLabel: e.target.value } }))} placeholder="Enter custom training type" /> : null}
              </Field>
              <Field label="Hours category">
                <Select value={form.trainingCategory} onChange={(e) => setForm((current) => ({ ...current, trainingCategory: e.target.value, gradingConfig: { ...current.gradingConfig, customTrainingCategoryLabel: e.target.value === "CUSTOM" ? current.gradingConfig.customTrainingCategoryLabel : "" } }))}>
                  <option value="COMPANY">Company</option><option value="FACILITY">Facility</option><option value="HAZMAT">HazMat</option>
                  <option value="DRIVER">Driver / apparatus</option><option value="OFFICER">Officer development</option><option value="EMS">EMS</option><option value="OTHER">Other</option>
                  <option value="CUSTOM">Custom…</option>
                </Select>
                {form.trainingCategory === "CUSTOM" ? <Input className="mt-2" value={form.gradingConfig.customTrainingCategoryLabel} onChange={(e) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, customTrainingCategoryLabel: e.target.value } }))} placeholder="Enter custom hours/RMS category" /> : null}
              </Field>
              <Field label="Credit hours" hint="Set 0 to use the class start and end times.">
                <Input type="number" min="0" max="24" step="0.25" value={form.creditHours} onChange={(e) => setForm({ ...form, creditHours: Number(e.target.value) })} />
              </Field>
              <Field label="Default location"><Input maxLength={180} value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Training tower / Station 2" /></Field>
              </div>
            </div>
            <section className="space-y-4">
              <h3 className="font-bold text-navy-900">Checklist</h3>
              <p className="text-sm text-navy-600">Use attendance only, attach a published checklist, or open the checklist builder to create, copy, or import one.</p>
              <Field label="Published skills checklist" hint={form.classType === "CPR" ? "Required for CPR templates." : "Optional for attendance-only training."}><Select value={form.checklistVersionId} onChange={(e) => setForm({ ...form, checklistVersionId: e.target.value })}><option value="">Attendance only / no checklist</option>{setup?.checklists.map((item) => <option key={item.id} value={item.id}>{item.title} v{item.version} · {item.skillCount} skills</option>)}</Select></Field>
              {selectedChecklist ? <div className="rounded-lg bg-navy-50 p-4 text-sm"><strong>{selectedChecklist.title} v{selectedChecklist.version}</strong><p className="mt-1 text-navy-600">{selectedChecklist.skillCount} skills. This exact published checklist version stays attached to the Training Sheet.</p></div> : null}
              <div className="rounded-lg border border-dashed border-navy-300 p-4"><h4 className="font-semibold">Need a different checklist?</h4><p className="mt-1 text-sm text-navy-600">Create one manually, copy a starter or existing checklist, or import checklist text or a source file. Publish it, then return and select it here.</p><div className="mt-3 flex flex-wrap gap-2"><Link href="/training-sheet-templates/components/checklists" className="inline-flex min-h-11 items-center rounded-md border border-navy-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900">Open skill checklist library</Link><Link href="/smart-import?returnTo=/training-sheet-templates" className="inline-flex min-h-11 items-center rounded-md border border-navy-300 bg-white px-4 py-2 text-sm font-semibold text-navy-900">Import checklist</Link></div></div>
            </section>
            <div className="space-y-4">
            <section className="rounded-lg border border-navy-200 p-4">
              <h3 className="font-semibold">Saved CE category groups</h3>
              <p className="mt-1 text-xs text-navy-600">Select a department CE set to copy its categories into this template. Existing templates retain their saved categories if the reusable set changes later.</p>
              <Field label="CE category set">
                <Select value={selectedCeSystemId} onChange={(event) => applyCeSystem(event.target.value)}>
                  <option value="">Choose a saved CE category set</option>
                  {ceSystems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}
                </Select>
              </Field>
              {selectedCeSystemId ? <div className="mt-3 space-y-2">
                {ceSystems.find((item) => item.id === selectedCeSystemId)?.data.ceGroups?.map((group, index) => (
                  <div key={index} className="rounded-md bg-navy-50 p-3">
                    <p className="text-sm font-semibold">{group.name}</p>
                    <div className="mt-2 flex flex-wrap gap-2">{group.categories.map((category) => <label key={category} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.ceCredits.some((item) => item.category === category)} onChange={(event) => setForm((current) => ({ ...current, ceCredits: event.target.checked ? [...current.ceCredits, { category, hours: 0 }] : current.ceCredits.filter((item) => item.category !== category) }))} />{category}</label>)}</div>
                  </div>
                ))}
              </div> : null}
              {form.ceCredits.length ? <div className="mt-3 space-y-2">
                <p className="text-sm font-semibold">Default credit allocations (hours)</p>
                {form.ceCredits.map((item, index) => <div key={index} className="flex items-center gap-3">
                  <span className="flex-1 text-sm">{item.category}</span>
                  <input aria-label={item.category + " credit hours"} className="w-24 rounded-md border border-navy-300 p-2 text-sm" type="number" min="0" max="24" step="0.25" value={item.hours} onChange={(event) => setForm((current) => ({ ...current, ceCredits: current.ceCredits.map((credit, i) => i === index ? { ...credit, hours: Number(event.target.value) } : credit) }))} />
                </div>)}
              </div> : null}
            </section>
            {!selectedCeSystemId ? (
              <section className="rounded-lg border border-navy-200 p-4">
                <h3 className="font-semibold">{form.topic === "EMS" ? "EMS CE categories" : "Custom CE credit categories"}</h3>
                <p className="mt-1 text-xs text-navy-600">Add the CE categories instructors can use for this training topic. EMS categories can match your state or department requirements. Instructors assign the hours on each Training Sheet.</p>
                <div className="mt-3 space-y-3">
                  {form.ceCredits.map((allocation, index) => <div key={"custom-ce-credit-" + index} className="flex gap-2 rounded-lg border border-navy-200 p-3">
                    <Input aria-label={"CE category " + (index + 1)} maxLength={80} value={allocation.category} placeholder={form.topic === "EMS" ? "e.g. Airway, Cardiology, Local / State" : "e.g. Fire Operations, Driver Training"} onChange={(event) => setForm((current) => ({ ...current, ceCredits: current.ceCredits.map((item, itemIndex) => itemIndex === index ? { ...item, category: event.target.value } : item) }))} />
                    <Button type="button" variant="secondary" onClick={() => setForm((current) => ({ ...current, ceCredits: current.ceCredits.filter((_, itemIndex) => itemIndex !== index) }))}>Remove</Button>
                  </div>)}
                </div>
                <Button type="button" variant="secondary" className="mt-3" onClick={() => setForm((current) => ({ ...current, ceCredits: [...current.ceCredits, { category: "", hours: 0 }] }))}>+ Add CE category</Button>
              </section>
            ) : null}
            <section className="rounded-lg border border-navy-200 p-4">
              <h3 className="font-semibold">Training system</h3>
              <p className="mt-1 text-xs text-navy-600">Choose a prebuilt or department-created grading system. Its grading rules are copied into this template and can still be adjusted below.</p>
              <Field label="Grading system"><Select value={selectedTrainingSystemId} onChange={(event) => applyTrainingSystem(event.target.value)}>
                <option value="">Build custom scoring for this template</option>
                <optgroup label="Prebuilt training systems">
                  {PREBUILT_TRAINING_SYSTEMS.map((system) => <option key={system.id} value={`prebuilt:${system.id}`}>{system.name}</option>)}
                </optgroup>
                {trainingSystems.length ? <optgroup label="Department custom systems">
                  {trainingSystems.map((system) => <option key={system.id} value={system.id}>{system.name}</option>)}
                </optgroup> : null}
              </Select></Field>
              <label className="mt-3 flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={form.gradingConfig.writtenTestEnabled} onChange={(event) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, writtenTestEnabled: event.target.checked, writtenTestPassPercent: event.target.checked ? current.gradingConfig.writtenTestPassPercent ?? 80 : null } }))} />
                Record a written test score
              </label>
              {form.gradingConfig.writtenTestEnabled ? <Field label="Optional written test pass mark (%)"><Input type="number" min="0" max="100" value={form.gradingConfig.writtenTestPassPercent ?? ""} onChange={(event) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, writtenTestPassPercent: event.target.value === "" ? null : Number(event.target.value) } }))} /></Field> : null}
              <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" checked={form.gradingConfig.ccfEnabled} onChange={(event) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, ccfEnabled: event.target.checked, ccfPassPercent: event.target.checked ? current.gradingConfig.ccfPassPercent : null } }))} />
                Record a CCF score
              </label>
              {form.gradingConfig.ccfEnabled ? <Field label="Optional CCF pass mark (%)"><Input type="number" min="0" max="100" value={form.gradingConfig.ccfPassPercent ?? ""} onChange={(event) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, ccfPassPercent: event.target.value === "" ? null : Number(event.target.value) } }))} /></Field> : null}
              <div className="mt-4 border-t border-navy-100 pt-4">
                <h4 className="font-semibold">Custom result fields</h4>
                <p className="mt-1 text-xs text-navy-600">Add department-defined scores such as Scenario Performance, Equipment Check or Instructor Sign-off. Choose a score type and decide whether the field is required in More template options.</p>
                <Button type="button" variant="secondary" className="mt-3" onClick={() => setForm((current) => ({ ...current, customFields: [...current.customFields, { id: `grade-${Date.now()}-${current.customFields.length}`, label: "", type: "PASS_FAIL", required: true, appliesTo: "RESULT" }] }))} disabled={form.customFields.length >= 20}>+ Add custom grade</Button>
              </div>
            </section>
            <details className="rounded-lg border border-navy-200 p-4">
              <summary className="cursor-pointer font-semibold">More template options — RMS codes, objectives and custom fields</summary>
              <div className="mt-4 space-y-4">
<section className="rounded-lg border border-navy-200 p-4">
              <h3 className="font-semibold">Custom RMS entry categories</h3>
              <p className="mt-1 text-xs text-navy-600">List the department RMS categories or codes the instructor should use when entering this Training Sheet.</p>
              {(form.gradingConfig.rmsEntryCategories || []).map((category, index) => (
                <div key={index} className="mt-3 flex items-center gap-2">
                  <Input aria-label={`RMS category ${index + 1}`} value={category} placeholder="e.g. Fire Training — Company Operations" onChange={(event) => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, rmsEntryCategories: current.gradingConfig.rmsEntryCategories.map((item, itemIndex) => itemIndex === index ? event.target.value : item) } }))} />
                  <button type="button" className="min-h-11 rounded border border-navy-200 px-3 text-sm text-danger" onClick={() => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, rmsEntryCategories: current.gradingConfig.rmsEntryCategories.filter((_, itemIndex) => itemIndex !== index) } }))}>Remove</button>
                </div>
              ))}
              <Button type="button" variant="secondary" className="mt-3" onClick={() => setForm((current) => ({ ...current, gradingConfig: { ...current.gradingConfig, rmsEntryCategories: [...(current.gradingConfig.rmsEntryCategories || []), ""] } }))} disabled={(form.gradingConfig.rmsEntryCategories || []).length >= 20}>+ Add RMS category</Button>
            </section>
            <Field label="Training instructions and objectives" hint="Edit one idea at a time. Items remain in order when copied to the training sheet.">
              <div className="space-y-2 rounded-lg border border-navy-200 p-3">
                {(form.notes ? form.notes.split("\n") : [""]).map((item, index) => (
                  <div key={index} className="flex items-start gap-2">
                    <span className="min-w-6 pt-3 text-sm font-semibold text-navy-500">{index + 1}.</span>
                    <TextArea rows={2} value={item} onChange={(e) => setForm((current) => {
                      const lines = current.notes ? current.notes.split("\n") : [""];
                      lines[index] = e.target.value.replace(/\r?\n/g, " ");
                      return { ...current, notes: lines.join("\n") };
                    })} placeholder="One instruction or objective" />
                    <button type="button" aria-label={`Remove item ${index + 1}`} className="rounded border border-navy-200 px-2 py-2 text-xs" onClick={() => setForm((current) => {
                      const lines = current.notes ? current.notes.split("\n") : [""];
                      return { ...current, notes: lines.filter((_, i) => i !== index).join("\n") };
                    })}>Remove</button>
                  </div>
                ))}
                <Button type="button" variant="secondary" onClick={() => setForm((current) => ({ ...current, notes: current.notes ? current.notes + "\n" : "\n" }))}>+ Add item</Button>
              </div>
            </Field>
            <div className="rounded-lg border border-navy-200 p-4">
              <h3 className="font-semibold">Custom roster requirements and results</h3>
              <p className="mt-1 text-xs text-navy-600">Roster requirements collect information about each student, such as a certification email, state, or required skills-test confirmation. Result fields track performance. Required roster items must be completed before the sheet can be approved.</p>
              {form.customFields.map((field, index) => (
                <div key={field.id} className="mt-3 grid gap-2 rounded-md border border-navy-100 p-3 sm:grid-cols-2">
                  <Input aria-label={`Field ${index + 1} label`} value={field.label} placeholder="e.g. CCF or Test score" onChange={(e) => setForm((current) => ({ ...current, customFields: current.customFields.map((f, i) => i === index ? { ...f, label: e.target.value } : f) }))} />
                  <Select aria-label={`Field ${index + 1} type`} value={field.type} onChange={(e) => setForm((current) => ({ ...current, customFields: current.customFields.map((f, i) => i === index ? { ...f, type: e.target.value } : f) }))}>
                    {["TEXT", "EMAIL", "STATE", "LAST4", "NUMBER", "PERCENT", "DATE", "PASS_FAIL", "LETTER_GRADE", "SCORE_1_10", "CHECKBOX"].map((type) => <option key={type} value={type}>{type === "LAST4" ? "Last 4 digits" : type.replace("_", " ")}</option>)}
                  </Select>
                  <Select aria-label={`Field ${index + 1} applies to`} value={field.appliesTo || "RESULT"} onChange={(e) => setForm((current) => ({ ...current, customFields: current.customFields.map((f, i) => i === index ? { ...f, appliesTo: e.target.value as "ROSTER" | "RESULT" } : f) }))}>
                    <option value="ROSTER">Roster requirement</option><option value="RESULT">Training result</option>
                  </Select>
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={field.required} onChange={(e) => setForm((current) => ({ ...current, customFields: current.customFields.map((f, i) => i === index ? { ...f, required: e.target.checked } : f) }))} />Required</label>
                  <button type="button" className="text-sm text-danger" onClick={() => setForm((current) => ({ ...current, customFields: current.customFields.filter((_, i) => i !== index) }))}>Remove field</button>
                </div>
              ))}
              <div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => setForm((current) => ({ ...current, customFields: [...current.customFields, { id: `roster-${Date.now()}-${current.customFields.length}`, label: "", type: "TEXT", required: true, appliesTo: "ROSTER" }] }))} disabled={form.customFields.length >= 20}>+ Add roster requirement</Button><Button type="button" variant="secondary" onClick={() => setForm((current) => ({ ...current, customFields: [...current.customFields, { id: `result-${Date.now()}-${current.customFields.length}`, label: "", type: "TEXT", required: false, appliesTo: "RESULT" }] }))} disabled={form.customFields.length >= 20}>+ Add result field</Button></div>
              <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">Last four digits of an SSN are still sensitive personal information. Collect them only when your certification or records process requires them; consider using a student or certificate ID instead.</p>
            </div>
              </div>
            </details>
            </div>
            <div className="space-y-4">
              <h3 className="font-bold text-navy-900">Review template</h3>
              <div className="rounded-xl border border-navy-200 bg-navy-50 p-5">
                <div className="flex flex-wrap gap-2"><Badge tone="neutral">{form.topic === "CUSTOM" ? form.gradingConfig.customTopicLabel || "Custom topic" : TOPIC_LABELS[form.topic] || "Other"}</Badge>{form.checklistVersionId ? <Badge tone="current">Checklist</Badge> : <Badge tone="neutral">Attendance only</Badge>}{form.gradingConfig.writtenTestEnabled ? <Badge tone="current">Written test</Badge> : null}{form.gradingConfig.ccfEnabled ? <Badge tone="current">CCF</Badge> : null}{form.ceCredits.length ? <Badge tone="current">{form.topic === "EMS" ? "EMS CE" : form.topic === "FIRE" ? "Fire credits" : "Credit categories"}</Badge> : null}</div>
                <h4 className="mt-3 text-xl font-bold">{form.name || "Untitled template"}</h4><p className="mt-1 text-navy-700">{form.defaultTitle || form.name || "No default Training Sheet title"}</p>
                <p className="mt-3 text-sm"><strong>Checklist:</strong> {selectedChecklist ? selectedChecklist.title + " v" + selectedChecklist.version + " · " + selectedChecklist.skillCount + " skills" : "Attendance only"}</p>
                <p className="mt-1 text-sm"><strong>Credit:</strong> {form.creditHours ? form.creditHours + " hours" : "Calculated from class duration"}</p>
                {form.ceCredits.length ? <p className="mt-1 text-sm"><strong>{form.topic === "EMS" ? "EMS CE options" : form.topic === "FIRE" ? "Fire credit options" : "Credit categories"}:</strong> {form.ceCredits.map((item) => item.category).join(" · ")}</p> : null}
                {form.customFields.some((item) => item.appliesTo === "ROSTER") ? <p className="mt-1 text-sm"><strong>Roster requirements:</strong> {form.customFields.filter((item) => item.appliesTo === "ROSTER").map((item) => item.label || "Untitled").join(" · ")}</p> : null}
                {form.customFields.some((item) => item.appliesTo !== "ROSTER") ? <p className="mt-1 text-sm"><strong>Training results:</strong> {form.customFields.filter((item) => item.appliesTo !== "ROSTER").map((item) => item.label || "Untitled").join(" · ")}</p> : null}
                {form.gradingConfig.rmsEntryCategories.length ? <p className="mt-1 text-sm"><strong>RMS categories:</strong> {form.gradingConfig.rmsEntryCategories.filter(Boolean).join(" · ")}</p> : null}
              </div>
              {validationWarnings.length ? <div className="rounded-lg border border-amber-300 bg-amber-50 p-4"><h4 className="font-semibold text-amber-900">Review before saving</h4><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">{validationWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></div> : <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-900">Template is ready to save.</div>}
            <label className="flex min-h-12 items-center gap-3 rounded-lg border border-navy-200 p-3 text-sm font-semibold">
              <input type="checkbox" checked={form.selfRegistration} onChange={(e) => setForm({ ...form, selfRegistration: e.target.checked })} />
              Enable QR self-registration by default
            </label>
            <Field label={"Default proctors (" + form.proctorUserIds.length + ")"} hint="They will be assigned automatically when this template is used.">
              <div className="max-h-48 space-y-1 overflow-auto rounded-md border border-navy-200 p-2">
                {setup?.proctors.map((person) => (
                  <label key={person.userId} className="flex min-h-11 items-center gap-3 rounded px-2 hover:bg-navy-50">
                    <input type="checkbox" checked={form.proctorUserIds.includes(person.userId)} onChange={() => toggleProctor(person.userId)} />
                    <span>{person.name} · {person.role.toLowerCase().replaceAll("_", " ")}</span>
                  </label>
                ))}
              </div>
            </Field>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-navy-100 pt-4">
              {editingId ? <Button type="button" variant="secondary" onClick={reset}>Cancel</Button> : null}
              <Button type="submit" disabled={busy || validationWarnings.some((warning) => /require|name every|no longer published/i.test(warning))}>{busy ? "Saving…" : editingId ? "Save changes" : "Save template"}</Button>
            </div>
          </form>
        </Card> : null}
        {pageView === "LIBRARY" ? <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-navy-900">Department templates</h2>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
          </div>
          <div className="mb-3 space-y-2">
            <Input aria-label="Search templates" placeholder="Search CPR, SCBA, drill…" value={librarySearch} onChange={(event) => setLibrarySearch(event.target.value)} />
            <Select aria-label="Filter templates" value={libraryFilter} onChange={(event) => setLibraryFilter(event.target.value)}>
              <option value="ALL">All templates</option>
              <option value="ATTENDANCE">Attendance only</option>
              <option value="SKILLS">Skills checkoff</option>
            </Select>
            <Select aria-label="Filter templates by topic" value={topicFilter} onChange={(event) => setTopicFilter(event.target.value)}>
              <option value="ALL">All topics</option>
              {TEMPLATE_TOPICS.map((topic) => <option key={topic} value={topic}>{TOPIC_LABELS[topic]}</option>)}
            </Select>
            <p className="text-xs text-navy-500">Templates are grouped by topic. Skills grading comes from the linked published checklist.</p>
          </div>
          <div className="space-y-5">
            {visibleTemplates.length === 0 ? <Card className="p-5 text-sm text-navy-500">No templates match this topic. Create one for a recurring EMS, fire, HazMat, or department training session.</Card> : groupedTemplates.map((group) => (
              <section key={group.topic} aria-label={TOPIC_LABELS[group.topic]}>
                <h3 className="mb-2 font-bold text-navy-800">{TOPIC_LABELS[group.topic]}</h3>
                <div className="space-y-3">
                  {group.items.map((item) => (
              <Card key={item.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-navy-900">{item.name}</h3><Badge tone="neutral">v{item.revision || 1}</Badge>{item.archived ? <Badge tone="neutral">Archived</Badge> : null}{item.checklistVersionId ? <Badge tone="current">Checklist</Badge> : <Badge tone="neutral">Attendance</Badge>}{item.gradingConfig?.writtenTestEnabled ? <Badge tone="current">Test</Badge> : null}{item.gradingConfig?.ccfEnabled ? <Badge tone="current">CCF</Badge> : null}{item.customFields?.length ? <Badge tone="current">Training results</Badge> : null}{item.gradingConfig?.rmsEntryCategories?.length ? <Badge tone="current">RMS categories</Badge> : null}{item.ceCredits?.length ? <Badge tone="current">CE</Badge> : null}{item.selfRegistration ? <Badge tone="current">QR</Badge> : null}</div>
                    <p className="mt-1 text-sm text-navy-600">{item.defaultTitle || item.name}</p>
                    <p className="mt-2 text-xs text-navy-500">{item.gradingConfig?.customTopicLabel || TOPIC_LABELS[item.topic] || "Other"} · {item.creditHours ? item.creditHours + " hr" : "uses class duration"} · {item.selfRegistration ? "QR enabled" : "QR off"}</p>
                    {item.ceCredits?.length ? <p className="mt-1 text-xs text-navy-600">CE: {item.ceCredits.map((credit) => `${credit.category} ${credit.hours} hr`).join(" · ")}</p> : null}
                    {item.checklistVersionId ? <p className="mt-1 text-xs text-navy-600">Checklist attached</p> : null}
                    {item.gradingConfig?.writtenTestEnabled ? <p className="mt-1 text-xs text-navy-600">Written test score{item.gradingConfig.writtenTestPassPercent != null ? ` · pass ${item.gradingConfig.writtenTestPassPercent}%` : ""}</p> : null}
                    {item.notes ? <p className="mt-2 line-clamp-3 text-sm text-navy-700">{item.notes}</p> : null}{item.updatedAt ? <p className="mt-2 text-xs text-navy-500">Updated {new Date(item.updatedAt).toLocaleDateString()}</p> : null}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {!item.archived ? <Link href={`/classes?template=${encodeURIComponent(item.id)}`} className="inline-flex min-h-11 items-center rounded-md bg-fire px-4 py-2 text-sm font-semibold text-white">Use template</Link> : null}
                  <Button type="button" variant="secondary" onClick={() => edit(item)}>Edit</Button>
                   <Button type="button" variant="secondary" onClick={() => duplicate(item)}>Duplicate</Button>
                  <Button type="button" variant="secondary" onClick={() => void archive(item)}>{item.archived ? "Restore" : "Archive"}</Button>
                </div>
              </Card>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div> : null}
      </div>
    </div>
  );
}
