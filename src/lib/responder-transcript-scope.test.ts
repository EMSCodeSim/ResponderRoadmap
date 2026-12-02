import { describe, expect, it } from "vitest";
import { matchingTranscriptMembers, resolveTranscriptScope, transcriptYearBounds } from "./responder-transcript-scope";

describe("transcript scope", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  it.each([["2025", "2025"], ["this year", "2026"], ["last year", "2025"], ["all-time", undefined]])("resolves %s", (query, year) => {
    expect(resolveTranscriptScope(query, now)).toEqual({ ok: true, year });
  });
  it.each(["March 2026", "last 30 days", "year to date", "2025 and this year", "2025 and 2026", "2025-01-01", "Q1 2026", "all-time 2026"])("rejects unsupported scope %s", query => {
    expect(resolveTranscriptScope(query, now).ok).toBe(false);
  });
});
describe("transcript identity", () => {
  const member = (name: string) => ({ user: { name } });
  it("does not match substrings", () => {
    expect(matchingTranscriptMembers("Joann Lee training hours", [member("Ann Lee")])).toEqual([]);
  });
  it("retains duplicate names for disambiguation", () => {
    expect(matchingTranscriptMembers("John Smith training hours", [member("John Smith"), member("John Smith")])).toHaveLength(2);
  });
  it("normalizes case and spaces", () => {
    expect(matchingTranscriptMembers("JOHN   SMITH training hours", [member("John Smith")])).toHaveLength(1);
  });
  it("does not silently resolve overlapping full names", () => {
    expect(matchingTranscriptMembers("John Smith Jr. training hours", [member("John Smith"), member("John Smith Jr.")])).toHaveLength(2);
  });
});

describe("department timezone", () => {
  it("uses Colorado midnight at both calendar boundaries", () => {
    const bounds = transcriptYearBounds("2026", "America/Denver");
    expect(bounds.start.toISOString()).toBe("2026-01-01T07:00:00.000Z");
    expect(bounds.endExclusive.toISOString()).toBe("2027-01-01T07:00:00.000Z");
  });
  it("resolves relative year in department timezone", () => {
    expect(resolveTranscriptScope("this year", new Date("2027-01-01T03:00:00Z"), "America/Denver")).toEqual({ ok: true, year: "2026" });
  });
});
