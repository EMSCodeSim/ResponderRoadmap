"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { ISO_TRAINING_GUIDE, ISO_TRAINING_SOURCE, ISO_TRAINING_TARGETS, type IsoTrainingReport, type IsoTrainingReadiness } from "@/lib/iso-training-readiness";
import { Badge, Button, Card, Input, Select } from "@/components/ui";

type Row = IsoTrainingReadiness["rows"][number];
type Target = { actual: number; target: number; remaining: number; met: boolean };
const hours = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 6 });
const monthLabel = (month: number) => new Intl.DateTimeFormat(undefined, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, month - 1, 1)));
const periodLabel = (value: string) => new Intl.DateTimeFormat(undefined, { year: "numeric", month: "long", timeZone: "UTC" }).format(new Date(value + "-01T00:00:00Z"));

function TargetCell({ label, target, detail }: { label: string; target: Target; detail?: string }) {
  return <div className="min-w-0 rounded-md border border-navy-100 bg-white p-2.5">
    <p className="text-xs font-semibold text-navy-600">{label}</p>
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <span className="font-bold tabular-nums text-navy-950">{hours(target.actual)} / {target.target} h</span>
      <Badge tone={target.met ? "current" : "warn"}>{target.met ? "Met" : hours(target.remaining) + " h short"}</Badge>
    </div>
    {detail ? <p className="mt-1 text-xs text-navy-500">{detail}</p> : null}
  </div>;
}

function MemberRow({ row, month, selectedMet }: { row: Row; month: number; selectedMet?: boolean }) {
  const missed = row.companyMonths.filter(item => !item.met);
  return <li className="rounded-lg border border-navy-200 bg-navy-50/40 p-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <Link href={"/members/" + encodeURIComponent(row.id)} className="break-words font-bold text-navy-950 hover:text-fire underline">{row.name}</Link>
        <p className="text-xs text-navy-600">{[row.rank, row.position, row.shift ? "Shift " + row.shift : "No shift"].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="flex flex-wrap gap-1"><Badge tone={row.coreMet ? "current" : "warn"}>{row.coreMet ? "Tracked targets met" : "Core targets outstanding"}</Badge>{selectedMet !== undefined ? <Badge tone={selectedMet ? "current" : "warn"}>{selectedMet ? "Selected benchmark met" : "Selected benchmark below target"}</Badge> : null}</div>
    </div>
    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
      <TargetCell label={monthLabel(month) + " company"} target={row.company} />
      <TargetCell label="Facility · year to date" target={row.facility} />
      <TargetCell label="HazMat · longest session" target={row.hazmat} detail={hours(row.hazmat.totalHours) + " h total recorded"} />
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-navy-600">
      <span><strong>Company months met:</strong> {row.companyMonths.length - missed.length}/{row.companyMonths.length}</span>
      <span><strong>Officer training:</strong> {hours(row.officerHours)} / {ISO_TRAINING_TARGETS.officer} h benchmark</span>
      <span><strong>Driver training:</strong> {hours(row.driverHours)} h recorded (12 h existing / 60 h new)</span>
    </div>
    {missed.length ? <details className="mt-2 text-xs text-navy-700">
      <summary className="cursor-pointer font-semibold text-fire">Review {missed.length} company {missed.length === 1 ? "month" : "months"} below target</summary>
      <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {missed.map(item => <li key={item.month} className="rounded border border-navy-200 bg-white p-2">{monthLabel(item.month)}: {hours(item.actual)} / {item.target} h</li>)}
      </ul>
    </details> : null}
  </li>;
}

function SummaryMetric({ label, actual, total }: { label: string; actual: number; total: number }) {
  return <div className="rounded-md border border-navy-200 bg-white p-3">
    <div className="text-xl font-bold tabular-nums text-navy-950">{actual}<span className="text-sm font-normal text-navy-500"> / {total}</span></div>
    <p className="mt-1 text-xs font-semibold text-navy-600">{label}</p>
  </div>;
}

export function IsoTrainingReadinessCard() {
  const [report, setReport] = useState<IsoTrainingReport | null>(null);
  const [period, setPeriod] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [shift, setShift] = useState("ALL");
  const [rank, setRank] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [benchmark, setBenchmark] = useState("CORE");
  const [page, setPage] = useState(0);
  const pageSize = 12;
  useEffect(() => {
    let active = true;
    const path = "reports/iso-training-readiness" + (period ? "?period=" + encodeURIComponent(period) : "");
    api<IsoTrainingReport>(path, { cache: "no-store" }).then(result => {
      if (active) { setReport(result); setFailed(false); }
    }).catch(() => {
      if (active) { setReport(null); setFailed(true); }
    });
    return () => { active = false; };
  }, [period, attempt]);

  if (report?.applicable === false) return null;
  const title = <div><div className="kicker">ISO TRAINING READINESS</div><h2 className="display mt-1 text-xl font-bold">ISO training requirements</h2></div>;
  const link = <a href={ISO_TRAINING_GUIDE} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-fire underline">ISO guide ↗</a>;
  if (!report || (period && report.period !== period)) return <Card className="p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">{title}{link}</div>
    {failed ? <div className="mt-3 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-danger">ISO training evidence could not load. Readiness is unknown.</p><Button variant="secondary" onClick={() => { setFailed(false); setAttempt(value => value + 1); }}>Retry</Button></div> :
      <p role="status" className="mt-3 text-sm text-navy-500">Loading approved training records…</p>}
  </Card>;
  const rows = report.rows;
  const shifts = [...new Set(rows.map(row => row.shift).filter((value): value is string => Boolean(value)))].sort();
  const ranks = [...new Set(rows.map(row => row.rank).filter((value): value is string => Boolean(value)))].sort();
  const benchmarkMet = (row: Row) => benchmark === "COMPANY" ? row.company.met :
    benchmark === "FACILITY" ? row.facility.met : benchmark === "HAZMAT" ? row.hazmat.met :
    benchmark === "OFFICER" ? row.officerHours >= ISO_TRAINING_TARGETS.officer :
    benchmark === "DRIVER" ? row.driverHours >= ISO_TRAINING_TARGETS.existingDriver :
    benchmark === "NEW_DRIVER" ? row.driverHours >= ISO_TRAINING_TARGETS.newDriver : row.coreMet;
  const scoped = rows.filter(row => (shift === "ALL" || (row.shift || "UNASSIGNED") === shift) &&
    (rank === "ALL" || (row.rank || "UNASSIGNED") === rank) &&
    (status === "ALL" || (status === "MET" ? benchmarkMet(row) : !benchmarkMet(row))) &&
    [row.name, row.rank, row.position].filter(Boolean).join(" ").toLowerCase().includes(search.trim().toLowerCase())).sort((a,b) => Number(benchmarkMet(a)) - Number(benchmarkMet(b)) || a.name.localeCompare(b.name));
  const lastPage = Math.max(0, Math.ceil(scoped.length / pageSize) - 1);
  const actualPage = Math.min(page, lastPage);
  const filtered = scoped.slice(actualPage * pageSize, (actualPage + 1) * pageSize);
  const periods = Array.from({ length: 36 }, (_, index) => {
    const year = Number(report.latestPeriod.slice(0, 4));
    const month = Number(report.latestPeriod.slice(5));
    const date = new Date(Date.UTC(year, month - 1 - index, 1));
    return date.toISOString().slice(0, 7);
  }).filter(value => value >= "2000-01");
  return <Card id="iso-training-requirements" className="p-5 scroll-mt-6">
    <div className="flex flex-wrap items-start justify-between gap-2">{title}{link}</div>
    <p className="mt-2 text-sm text-navy-700">Approved Training Sheets with present attendance and recorded hours, through {periodLabel(report.period)} ({report.timezone}). Review the current active roster against published maximum-credit training benchmarks.</p>
    <div className="mt-3 max-w-xs">
      <label className="mb-1 block text-sm font-semibold text-navy-800" htmlFor="iso-period">Reporting month</label>
      <Select id="iso-period" value={period || report.period} onChange={event => { setPeriod(event.target.value); setPage(0); }}>
        {periods.map(value => <option key={value} value={value}>{periodLabel(value)}</option>)}
      </Select>
    </div>
    <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
      <SummaryMetric label="All tracked targets met" actual={report.summary.coreMet} total={rows.length} />
      <SummaryMetric label="Company · selected month" actual={report.summary.companyMet} total={rows.length} />
      <SummaryMetric label="Facility · year to date" actual={report.summary.facilityMet} total={rows.length} />
      <SummaryMetric label="HazMat · 6 h session" actual={report.summary.hazmatMet} total={rows.length} />
    </div>
    <p className="mt-3 text-xs text-navy-600">All tracked targets = 16 company hours in every month from January through the selected month, 18 facility hours year to date, and a recorded six-hour HazMat session. Current month and annual targets may still be in progress. Figures are not official ISO credit; confirm firefighter applicability and any partial-year membership or other records separately.</p>
    <details className="mt-4 rounded-lg border border-navy-200 p-3">
      <summary className="flex min-h-10 cursor-pointer flex-wrap items-center justify-between gap-2 font-semibold text-navy-950"><span>Review member progress</span><Badge tone="neutral">{rows.length} active members</Badge></summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs font-semibold text-navy-700">Find member<Input className="mt-1" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} placeholder="Name, rank or position" /></label>
        <label className="text-xs font-semibold text-navy-700">Shift<Select className="mt-1" value={shift} onChange={event => { setShift(event.target.value); setPage(0); }}><option value="ALL">All shifts</option>{shifts.map(value => <option key={value} value={value}>{value}</option>)}{rows.some(row => !row.shift) ? <option value="UNASSIGNED">Unassigned</option> : null}</Select></label>
        <label className="text-xs font-semibold text-navy-700">Rank<Select className="mt-1" value={rank} onChange={event => { setRank(event.target.value); setPage(0); }}><option value="ALL">All ranks</option>{ranks.map(value => <option key={value} value={value}>{value}</option>)}{rows.some(row => !row.rank) ? <option value="UNASSIGNED">Unassigned</option> : null}</Select></label>
        <label className="text-xs font-semibold text-navy-700">Compare benchmark<Select className="mt-1" value={benchmark} onChange={event => { setBenchmark(event.target.value); setPage(0); }}><option value="CORE">All tracked targets</option><option value="COMPANY">Company · selected month</option><option value="FACILITY">Facility · year to date</option><option value="HAZMAT">HazMat · session</option><option value="OFFICER">Officer · 12 h (hours only)</option><option value="DRIVER">Existing driver · 12 h (hours only)</option><option value="NEW_DRIVER">New driver · 60 h (hours only)</option></Select></label>
        <label className="text-xs font-semibold text-navy-700">Benchmark status<Select className="mt-1" value={status} onChange={event => { setStatus(event.target.value); setPage(0); }}><option value="ALL">Everyone</option><option value="MET">At or above benchmark</option><option value="OUTSTANDING">Below benchmark</option></Select></label>
      </div>
      <p role="status" className="mt-3 text-xs text-navy-600">{scoped.length} matching members · {scoped.filter(benchmarkMet).length} at or above selected benchmark · Below-target members first</p>
      {["OFFICER","DRIVER","NEW_DRIVER"].includes(benchmark) ? <p className="mt-2 rounded-md bg-navy-50 p-2 text-xs text-navy-700">Hours-only comparison, not an eligibility or completion decision. Filter to applicable ranks and confirm certifications, initial versus refresher training, and reporting period before crediting these records.</p> : null}
      {filtered.length ? <ul className="mt-3 space-y-3">{filtered.map(row => <MemberRow key={row.id} row={row} month={report.month} selectedMet={benchmark === "CORE" ? undefined : benchmarkMet(row)} />)}</ul> :
        <p className="mt-3 rounded-md bg-navy-50 p-3 text-sm text-navy-600">{rows.length ? "No members match these filters." : "No active members in this department."}</p>}
      {scoped.length > pageSize ? <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><Button variant="secondary" disabled={actualPage === 0} onClick={() => setPage(actualPage - 1)}>Previous</Button><span className="text-xs text-navy-600">Page {actualPage + 1} / {lastPage + 1}</span><Button variant="secondary" disabled={actualPage === lastPage} onClick={() => setPage(actualPage + 1)}>Next</Button></div> : null}
    </details>
    <details className="mt-3 rounded-lg border border-navy-200 p-3 text-sm text-navy-700">
      <summary className="min-h-10 cursor-pointer font-semibold text-navy-950">Role-specific and manual review</summary>
      <ul className="mt-2 list-disc space-y-2 pl-5">
        <li>Officers: {ISO_TRAINING_TARGETS.officer} hours of annual continuing education plus certification. Member rows report officer-category hours; certification and officer applicability require review.</li>
        <li>Existing driver/operators: {ISO_TRAINING_TARGETS.existingDriver} hours; new driver/operators: {ISO_TRAINING_TARGETS.newDriver} hours. Driver-category hours are shown, but current records do not identify initial versus refresher training or the applicable driver reporting interval.</li>
        <li>Recruits: {ISO_TRAINING_TARGETS.recruit} hours during the first year. Recruit start dates and recruit-specific course hours are not inferred from Roadmap account or rank.</li>
        <li>Prefire planning, training-facility eligibility, outside records, category eligibility and other FSRS criteria need separate evidence review. Verify with Verisk before a PPC evaluation.</li>
      </ul>
      <a href={ISO_TRAINING_SOURCE} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block font-semibold text-fire underline">Official Verisk training guidance ↗</a>
    </details>
  </Card>;
}
