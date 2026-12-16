import { trainingSheetInputToIso } from "./training-sheet-local-time";

/** Matches the app's minute-then-quarter-hour rounding. */
export function roundTrainingHours(hours: number) {
  return Math.max(0, Math.round(Math.round(hours * 60) / 15) / 4);
}

export function elapsedTrainingHours(start: string, end: string): number | null {
  const startIso = trainingSheetInputToIso(start);
  const endIso = trainingSheetInputToIso(end);
  if (!startIso || !endIso) return null;
  const elapsed = (Date.parse(endIso) - Date.parse(startIso)) / 3_600_000;
  return elapsed < 0 ? null : roundTrainingHours(elapsed);
}

export type TrainingCeComponent = {
  id: string;
  kind: string;
  name: string;
  data: { ceGroups?: Array<{ name?: string; categories?: string[] }>; ceCredits?: Array<{ category: string }> };
};

export function trainingCeOptions(components: TrainingCeComponent[]) {
  return components.filter((item) => item.kind === "EMS_CE_LIST").flatMap((item) => {
    const groups = item.data.ceGroups?.length ? item.data.ceGroups : [{ categories: item.data.ceCredits?.map(({ category }) => category) }];
    return groups.flatMap((group, index) => {
      const name = group.name?.trim();
      const categories = [...new Set((group.categories || []).map((value) => value.trim()).filter(Boolean).map((value) => (name ? `${name} — ${value}` : value).slice(0, 80)))];
      return categories.length ? [{ id: `${item.id}:${index}`, name: name ? `${item.name} · ${name}` : item.name, categories }] : [];
    });
  });
}
