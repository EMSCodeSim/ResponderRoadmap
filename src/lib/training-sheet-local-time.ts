/** Turn an instant into the minute precision used by a local browser time picker. */
export function trainingSheetLocalInputValue(date: Date): string {
  if (!Number.isFinite(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Give the API an unambiguous instant, not a zone-less datetime-local string. */
export function trainingSheetInputToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value);
  // Besides malformed dates, this rejects nonexistent local times during a DST jump.
  return trainingSheetLocalInputValue(date) === value ? date.toISOString() : null;
}
