"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { Badge, Button, Card, Field, Input } from "@/components/ui";

type TranscriptRow = {
  id: string; title: string; date: string; trainingCategory: string; hours: number;
  ceCredits: Array<{ category: string; hours: number }>;
  instructors: string; attendance: string; finalResult: string | null; writtenScore: number | null; ccfScore: number | null;
  evaluations: Array<{ title: string; result: string; evaluator: string; evaluatedAt: string }>;
};
type Summary = {
  totalTrainingHours: number; totalCeHours: number; completedClasses: number;
  byTrainingCategory: Array<{ category: string; hours: number }>;
  byCeGroup: Array<{ name: string; hours: number }>;
  byCeCategory: Array<{ category: string; hours: number; classes: number }>;
  requiredHours: number | null; remainingHours: number | null;
};
type Page = { departmentName: string; memberName: string; records: TranscriptRow[]; nextCursor: string | null; summary: Summary; discrepancies: Array<{ classId: string; title: string; message: string }> };

function csvCell(value: unknown) { return `"${String(value ?? "").replaceAll('"', '""')}"`; }

export default function TranscriptPanel({ mode }: { mode: "history" | "ce" }) {
  const params = useParams<{ id: string }>();
  const [period, setPeriod] = useState("current");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [rows, setRows] = useState<TranscriptRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const range = useMemo(() => {
    const year = new Date().getFullYear();
    if (period === "current") return { start: `${year}-01-01`, end: `${year}-12-31` };
    if (period === "previous") return { start: `${year - 1}-01-01`, end: `${year - 1}-12-31` };
    if (period === "custom") return { start: customStart, end: customEnd };
    return { start: "", end: "" };
  }, [period, customStart, customEnd]);

  const endpoint = useMemo(() => {
    const query = new URLSearchParams({ limit: "50" });
    if (range.start) query.set("start", range.start);
    if (range.end) query.set("end", range.end);
    return `members/${params.id}/training-history?${query.toString()}`;
  }, [params.id, range]);

  const loadFirst = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const result = await api<Page>(endpoint);
      setPage(result); setRows(result.records); setCursor(result.nextCursor);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load training history."); }
    finally { setLoading(false); }
  }, [endpoint]);

  useEffect(() => { void loadFirst(); }, [loadFirst]);

  async function loadMore() {
    if (!cursor || !page) return;
    setLoading(true); setError(null);
    try {
      const result = await api<Page>(`${endpoint}&cursor=${encodeURIComponent(cursor)}`);
      setRows((current) => [...current, ...result.records]); setCursor(result.nextCursor);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to load more records."); }
    finally { setLoading(false); }
  }

  async function loadEverything() {
    let next = cursor;
    const complete = [...rows];
    while (next) {
      const result = await api<Page>(`${endpoint}&cursor=${encodeURIComponent(next)}`);
      complete.push(...result.records); next = result.nextCursor;
    }
    setRows(complete); setCursor(null);
    return complete;
  }

  async function showCategory(category: string) {
    if (cursor) await loadEverything();
    setActiveCategory(activeCategory === category ? null : category);
  }

  async function exportCsv() {
    const complete = cursor ? await loadEverything() : rows;
    const header = ["Department", "Member", "Reporting period", "Class title", "Date", "Training category", "Instructor(s)", "Attendance", "Training hours", "CE category allocations", "CE hours", "Final result", "Evaluation results"];
    const periodLabel = range.start || range.end ? `${range.start || "Beginning"} to ${range.end || "Present"}` : "All time";
    const lines = complete.map((row) => [page?.departmentName, page?.memberName, periodLabel, row.title, new Date(row.date).toLocaleDateString(), row.trainingCategory, row.instructors, row.attendance, row.hours, row.ceCredits.map((credit) => `${credit.category}: ${credit.hours}`).join("; "), row.ceCredits.reduce((sum, credit) => sum + credit.hours, 0), row.finalResult || "", row.evaluations.map((item) => `${item.title}: ${item.result} (${item.evaluator})`).join("; ")].map(csvCell).join(","));
    const totals = [page?.departmentName, page?.memberName, periodLabel, "TOTALS", "", "", "", "", page?.summary.totalTrainingHours, "", page?.summary.totalCeHours, "", ""].map(csvCell).join(",");
    const blob = new Blob([[header.map(csvCell).join(","), ...lines, totals].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const anchor = document.createElement("a");
    anchor.href = url; anchor.download = `${page?.memberName || "member"}-training-transcript.csv`; anchor.click(); URL.revokeObjectURL(url);
  }

  async function printReport() {
    try { if (cursor) await loadEverything(); window.setTimeout(() => window.print(), 0); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Unable to prepare the printable transcript."); }
  }

  const displayRows = activeCategory ? rows.filter((row) => row.ceCredits.some((credit) => credit.category === activeCategory)) : rows;
  const periodLabel = range.start || range.end ? `${range.start || "Beginning"} to ${range.end || "Present"}` : "All time";
  return <div id="member-transcript-print" className="space-y-4">
    <Card className="print:hidden p-4">
      <div className="grid gap-3 md:grid-cols-4 md:items-end">
        <Field label="Reporting period"><select className="min-h-11 w-full rounded-md border border-navy-300 bg-white px-3" value={period} onChange={(event) => setPeriod(event.target.value)}>
          <option value="current">Current calendar year</option><option value="previous">Previous calendar year</option><option value="all">All time</option><option value="custom">Custom date range</option>
        </select></Field>
        {period === "custom" ? <><Field label="Start date"><Input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} /></Field><Field label="End date"><Input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} /></Field></> : null}
        <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => void exportCsv()} disabled={!page || loading}>Export CSV</Button><Button type="button" onClick={() => void printReport()} disabled={!page || loading}>Print {mode === "ce" ? "CE summary" : "transcript"}</Button></div>
      </div>
    </Card>
    {error ? <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p> : null}
    {loading && !page ? <p className="text-sm text-navy-500">Loading training history…</p> : null}
    {page ? <div className="space-y-4">
      <div className="hidden print:block"><h1 className="text-2xl font-bold">{mode === "ce" ? "Continuing Education Summary" : "Individual Training Transcript"}</h1><p>{page.departmentName} · {page.memberName} · {periodLabel}</p></div>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Card className="p-4"><div className="kicker">Training hours</div><strong className="display text-3xl">{page.summary.totalTrainingHours.toFixed(2)}</strong></Card>
        <Card className="p-4"><div className="kicker">CE hours</div><strong className="display text-3xl">{page.summary.totalCeHours.toFixed(2)}</strong></Card>
        <Card className="p-4"><div className="kicker">Completed classes</div><strong className="display text-3xl">{page.summary.completedClasses}</strong></Card>
        {page.summary.requiredHours != null ? <Card className="p-4"><div className="kicker">Annual hours remaining</div><strong className="display text-3xl">{page.summary.remainingHours?.toFixed(2)}</strong><p className="mt-1 text-xs text-navy-500">Earned {Math.max(0, page.summary.requiredHours - (page.summary.remainingHours || 0)).toFixed(2)} of {page.summary.requiredHours.toFixed(2)} required</p></Card> : null}
      </div>
      {mode === "ce" ? <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5"><h2 className="display text-xl font-bold">CE hours by group</h2>{page.summary.byCeGroup.length ? <ul className="mt-3 divide-y divide-navy-100">{page.summary.byCeGroup.map((item) => <li key={item.name} className="flex justify-between py-2"><span>{item.name}</span><strong>{item.hours.toFixed(2)} hr</strong></li>)}</ul> : <p className="mt-2 text-sm text-navy-500">No department CE groups are configured.</p>}</Card>
        <Card className="p-5"><h2 className="display text-xl font-bold">CE hours by category</h2>{page.summary.byCeCategory.length ? <ul className="mt-3 divide-y divide-navy-100">{page.summary.byCeCategory.map((item) => <li key={item.category} className="flex justify-between py-2"><button type="button" className="text-left font-semibold text-fire underline print:no-underline" onClick={() => void showCategory(item.category)}>{item.category}<span className="ml-2 text-xs text-navy-500">({item.classes} classes)</span></button><strong>{item.hours.toFixed(2)} hr</strong></li>)}</ul> : <p className="mt-2 text-sm text-navy-500">No CE credit was recorded for this period.</p>}</Card>
      </div> : <Card className="p-5"><h2 className="display text-xl font-bold">Hours by training category</h2><ul className="mt-3 grid gap-2 sm:grid-cols-2">{page.summary.byTrainingCategory.map((item) => <li key={item.category} className="flex justify-between rounded-md border border-navy-200 p-3"><span>{item.category}</span><strong>{item.hours.toFixed(2)} hr</strong></li>)}</ul></Card>}
      {page.discrepancies.length ? <Card className="border-amber-300 bg-amber-50 p-4"><h2 className="font-semibold text-amber-950">Records needing review</h2><ul className="mt-2 list-inside list-disc text-sm text-amber-900">{page.discrepancies.map((item) => <li key={item.classId}>{item.title}: {item.message}</li>)}</ul></Card> : null}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="display text-xl font-bold">{activeCategory ? `Classes for ${activeCategory}` : "Class history"}</h2>{activeCategory ? <Button type="button" variant="secondary" onClick={() => setActiveCategory(null)}>Clear category filter</Button> : null}</div>
        <div className="overflow-x-auto"><table className="w-full min-w-[720px] border-collapse text-left text-sm"><thead><tr className="border-b border-navy-200"><th className="py-2 pr-3">Date / class</th><th className="py-2 pr-3">Category</th><th className="py-2 pr-3">Instructor</th><th className="py-2 pr-3">Training</th><th className="py-2 pr-3">CE allocation</th><th className="py-2">Results</th></tr></thead><tbody>{displayRows.map((row) => <tr key={row.id} className="border-b border-navy-100 align-top"><td className="py-3 pr-3"><Link className="font-semibold text-fire underline print:no-underline" href={`/classes/${row.id}`}>{row.title}</Link><div className="text-xs text-navy-500">{new Date(row.date).toLocaleDateString()}</div></td><td className="py-3 pr-3">{row.trainingCategory}</td><td className="py-3 pr-3">{row.instructors || "Not recorded"}</td><td className="py-3 pr-3">{row.hours.toFixed(2)} hr<br /><span className="text-xs">{row.attendance}</span></td><td className="py-3 pr-3">{row.ceCredits.length ? row.ceCredits.map((credit) => <div key={`${row.id}-${credit.category}`}>{credit.category}: {credit.hours.toFixed(2)} hr</div>) : "—"}</td><td className="py-3">{row.finalResult ? <Badge tone={row.finalResult === "PASS" ? "current" : "neutral"}>{row.finalResult}</Badge> : null}{row.writtenScore != null ? <div>Written: {row.writtenScore}</div> : null}{row.ccfScore != null ? <div>CCF: {row.ccfScore}</div> : null}{row.evaluations.map((item, index) => <div key={`${item.title}-${index}`} className="mt-1 text-xs">{item.title}: {item.result} · {item.evaluator}</div>)}</td></tr>)}</tbody></table></div>
        {!displayRows.length ? <p className="mt-3 text-sm text-navy-500">No completed classes found for this reporting period.</p> : null}
        {cursor ? <div className="mt-4 print:hidden"><Button type="button" variant="secondary" onClick={() => void loadMore()} disabled={loading}>{loading ? "Loading…" : "Load more history"}</Button></div> : null}
      </Card>
    </div> : null}
  </div>;
}
