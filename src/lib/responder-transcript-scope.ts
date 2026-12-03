export function matchingTranscriptMembers<T extends { user: { name: string } }>(question: string, roster: T[]): T[] {
  const normalize = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  const q = normalize(question);
  return roster.filter(member => {
    const name = normalize(member.user.name);
    if (!name) return false;
    const escaped = name.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
    return new RegExp("(?:^|[^\\p{L}\\p{N}])" + escaped + "(?=$|[^\\p{L}\\p{N}])", "u").test(q);
  });
}

export function resolveTranscriptScope(question: string, now = new Date(), timezone = "UTC", memberName?: string): { ok: true; year?: string } | { ok: false; message: string } {
  let localYear: number;
  try { localYear = Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric" }).format(now)); }
  catch { return { ok: false, message: "Department timezone is invalid; review department settings." }; }
  const normalize = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  let q = normalize(question);
  if (memberName) {
    const name = normalize(memberName).replace(/[.*+?^$(){}|[\]\\]/g, "\\  const localYear = Number(new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric" }).format(now));
  const q = question.toLowerCase();");
    if (name) q = q.replace(new RegExp("(?:^|[^\\p{L}\\p{N}])" + name + "(?=$|[^\\p{L}\\p{N}])", "gu"), " ");
  }
  const years = [...new Set(q.match(/\b(?:19|20)\d{2}\b/g) || [])];
  const thisYear = /\b(?:this|current) year\b/.test(q);
  const lastYear = /\b(?:last|previous) year\b/.test(q);
  const allTime = /\b(?:all[- ]time|all recorded dates|entire history)\b/.test(q);
  const unsupported = /\b(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|months?|weeks?|quarters?|days?|ytd|year[- ]to[- ]date|since|between|before|after|from|today|yesterday|tomorrow|next year|fiscal|financial year|academic year|semester|annual period|recently|recent|q[1-4])\b|\b\d{4}-\d{2}|\b\d{1,2}\/\d{1,2}|\b(?:last|past|next)\s+\d+\s+years?\b/.test(q);
  if (unsupported || years.length + Number(thisYear) + Number(lastYear) + Number(allTime) > 1) return { ok: false, message: "Please request one calendar year or all-time training history. Use the member transcript for custom dates." };
  return { ok: true, year: years[0] || (thisYear ? String(localYear) : lastYear ? String(localYear - 1) : undefined) };
}

export function transcriptYearBounds(year: string, timezone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" });
  const boundary = (y: number) => {
    const target = Date.UTC(y, 0, 1);
    let low = target - 86400000, high = target + 86400000;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const parts = formatter.formatToParts(new Date(mid));
      const part = (type: string) => Number(parts.find(p => p.type === type)?.value);
      const local = Date.UTC(part("year"), part("month") - 1, part("day"));
      if (local < target) low = mid + 1; else high = mid;
    }
    return new Date(low);
  };
  return { start: boundary(Number(year)), endExclusive: boundary(Number(year) + 1) };
}
