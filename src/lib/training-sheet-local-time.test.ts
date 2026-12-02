import { describe, expect, it } from "vitest";
import { trainingSheetInputToIso, trainingSheetLocalInputValue } from "./training-sheet-local-time";

describe("Training Sheet local times", () => {
  it("converts the wall-clock start and end to instants and round-trips them", () => {
    const localStart = "2026-12-02T11:52";
    const localEnd = "2026-12-02T12:22";
    const start = trainingSheetInputToIso(localStart)!;
    const end = trainingSheetInputToIso(localEnd)!;
    expect(start).toBe(new Date(2026, 11, 2, 11, 52).toISOString());
    expect(end).toBe(new Date(2026, 11, 2, 12, 22).toISOString());
    expect(trainingSheetLocalInputValue(new Date(start))).toBe(localStart);
    expect(trainingSheetLocalInputValue(new Date(end))).toBe(localEnd);
    expect(Date.parse(end) - Date.parse(start)).toBe(30 * 60_000);
    if (Intl.DateTimeFormat().resolvedOptions().timeZone === "America/Denver") {
      expect(start).toBe("2026-12-02T18:52:00.000Z");
      expect(trainingSheetInputToIso("2026-03-08T02:30")).toBeNull();
    }
  });

  it("rejects invalid input rather than silently changing the calendar date", () => {
    expect(trainingSheetInputToIso("")).toBeNull();
    expect(trainingSheetInputToIso("2026-02-31T11:52")).toBeNull();
    expect(trainingSheetInputToIso("2026-12-02T11:52Z")).toBeNull();
  });
});
