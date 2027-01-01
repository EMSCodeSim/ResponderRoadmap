/** Verisk public training-credit benchmarks. These are evidence targets, not a PPC rating. */
export const ISO_TRAINING_TARGETS = {
  company: 16,
  facility: 18,
  hazmatSession: 6,
  officer: 12,
  existingDriver: 12,
  newDriver: 60,
  recruit: 240,
} as const;

export const ISO_TRAINING_SOURCE = "https://www.isomitigation.com/ppc/technical/training/";
export const ISO_TRAINING_GUIDE = "https://fireopssim.com/iso-requirements.html";
const CATEGORIES = ["COMPANY", "FACILITY", "HAZMAT", "OFFICER", "DRIVER"] as const;
type Category = typeof CATEGORIES[number];

export type IsoRosterMember = {
  id: string; name: string; rank: string | null; position: string | null; shift: string | null;
};
export type IsoTrainingEvidence = {
  classId: string; memberId: string; startsAt: Date; category: string; hours: number;
};

export function isoLocalMonth(date: Date, timezone: string) {
  const options: Intl.DateTimeFormatOptions = { year: "numeric", month: "2-digit", timeZone: timezone };
  let formatter: Intl.DateTimeFormat;
  try { formatter = new Intl.DateTimeFormat("en-US", options); }
  catch { formatter = new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }); }
  const parts = formatter.formatToParts(date);
  return parts.find(part => part.type === "year")!.value + "-" + parts.find(part => part.type === "month")!.value;
}

export function validIsoPeriod(period: string, latest: string) {
  return /^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$/.test(period) && period <= latest;
}

const quantize = (hours: number) => Math.round(hours * 1_000_000) / 1_000_000;
export function isoHourTarget(hours: number, target: number) {
  const actual = quantize(hours);
  return { actual, target, remaining: Math.max(0, quantize(target - actual)), met: actual >= target };
}

/**
 * Evaluate current active roster against recorded-category training targets.
 * Officer/driver totals deliberately do not infer role eligibility or initial training periods.
 */
export function calculateIsoTrainingReadiness(
  roster: IsoRosterMember[], evidence: IsoTrainingEvidence[], period: string, timezone: string, now: Date,
) {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5));
  const first = period.slice(0, 4) + "-01";
  const buckets = new Map(roster.map(member => [member.id, {
    totals: Object.fromEntries(CATEGORIES.map(category => [category, 0])) as Record<Category, number>,
    company: Array<number>(month).fill(0), hazmatSession: 0,
  }]));
  const seen = new Set<string>();
  for (const record of evidence) {
    const bucket = buckets.get(record.memberId);
    if (!bucket || !Number.isFinite(record.hours) || record.hours <= 0 ||
        !Number.isFinite(record.startsAt.getTime()) || record.startsAt > now) continue;
    if (!CATEGORIES.includes(record.category as Category)) continue;
    const local = isoLocalMonth(record.startsAt, timezone);
    if (local < first || local > period) continue;
    const key = JSON.stringify([record.classId, record.memberId]);
    if (seen.has(key)) continue;
    seen.add(key);
    const category = record.category as Category;
    bucket.totals[category] += record.hours;
    if (category === "COMPANY") bucket.company[Number(local.slice(5)) - 1] += record.hours;
    if (category === "HAZMAT") bucket.hazmatSession = Math.max(bucket.hazmatSession, record.hours);
  }
  const rows = roster.map(member => {
    const bucket = buckets.get(member.id)!;
    const companyMonths = bucket.company.map((hours, index) => ({
      month: index + 1, ...isoHourTarget(hours, ISO_TRAINING_TARGETS.company),
    }));
    const company = companyMonths[month - 1];
    const facility = isoHourTarget(bucket.totals.FACILITY, ISO_TRAINING_TARGETS.facility);
    // The source describes a six-hour session; cumulative shorter drills are not treated as a qualifying session.
    const hazmat = { ...isoHourTarget(bucket.hazmatSession, ISO_TRAINING_TARGETS.hazmatSession), totalHours: quantize(bucket.totals.HAZMAT) };
    const coreMet = companyMonths.every(item => item.met) && facility.met && hazmat.met;
    return { ...member, company, companyMonths, facility, hazmat, coreMet,
      officerHours: quantize(bucket.totals.OFFICER), driverHours: quantize(bucket.totals.DRIVER) };
  }).sort((a,b) => Number(a.coreMet) - Number(b.coreMet) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { period, year, month, rows, summary: {
    members: rows.length,
    coreMet: rows.filter(row => row.coreMet).length,
    companyMet: rows.filter(row => row.company.met).length,
    facilityMet: rows.filter(row => row.facility.met).length,
    hazmatMet: rows.filter(row => row.hazmat.met).length,
  }};
}
export type IsoTrainingReadiness = ReturnType<typeof calculateIsoTrainingReadiness>;
export type IsoTrainingReport = { applicable: false } | ({ applicable: true; timezone: string; latestPeriod: string } & IsoTrainingReadiness);
