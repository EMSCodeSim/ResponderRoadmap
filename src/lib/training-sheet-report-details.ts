const trainingFormStart = "[TRAINING SHEET DETAILS]";
const trainingFormEnd = "[END TRAINING SHEET DETAILS]";

const summaryFields = [
  ["station", "Station"],
  ["shift", "Shift"],
  ["apparatus", "Apparatus used"],
  ["method", "Training method"],
  ["evaluation", "Evaluation method"],
  ["dayNight", "Day / Night"],
  ["instructors", "Instructors"],
] as const;

const descriptionFields = [
  ["objectives", "Objectives"],
  ["narrative", "Narrative"],
  ["resources", "Resources / links"],
  ["isoStandards", "ISO standards"],
] as const;

export type TrainingSheetDetail = { label: string; value: string };

export function formatTrainingSheetDetails(notes: string) {
  const summary: TrainingSheetDetail[] = [];
  const description: TrainingSheetDetail[] = [];
  const append = (items: TrainingSheetDetail[], label: string, value: unknown) => {
    if (typeof value === "string" && value.trim()) items.push({ label, value: value.trim() });
  };
  const start = notes.indexOf(trainingFormStart);
  if (start === -1) {
    append(description, "Training description / notes", notes);
    return { summary, description };
  }

  const payloadStart = start + trainingFormStart.length;
  // The writer stores one JSON block. Match its final delimiter in case a
  // narrative or other form field contains the same words as literal text.
  const end = notes.lastIndexOf(trainingFormEnd);
  if (end >= payloadStart) {
    try {
      const details: unknown = JSON.parse(notes.slice(payloadStart, end).trim());
      if (details && typeof details === "object" && !Array.isArray(details)) {
        const values = details as Record<string, unknown>;
        for (const [key, label] of summaryFields) append(summary, label, values[key]);
        for (const [key, label] of descriptionFields) append(description, label, values[key]);
      }
    } catch {
      // Never print storage payloads, even if a saved block is malformed.
    }
  }

  const legacy = [notes.slice(0, start), end >= payloadStart ? notes.slice(end + trainingFormEnd.length) : ""]
    .map((part) => part.trim()).filter(Boolean).join("\n\n");
  append(description, "Training description / notes", legacy);
  return { summary, description };
}


/** Preserve the CSV schema while formatting the internal notes block for people. */
export function trainingSheetNotesForExport(notes: string): string {
  if (!notes.includes(trainingFormStart)) return notes;
  const { summary, description } = formatTrainingSheetDetails(notes);
  return [...summary, ...description]
    .map(({ label, value }) => `${label}: ${value}`)
    .join("\n");
}
