import { acquisitionSource } from "@/lib/acquisition";
import { describe, expect, it } from "vitest";
import { isMarketingEvent, MARKETING_EVENTS } from "@/lib/analytics";

describe("marketing analytics", () => {
  it("lists the conversion events used on the homepage and demo", () => {
    expect(MARKETING_EVENTS).toEqual([
      "homepage_demo_clicked",
      "homepage_iphone_app_clicked",
      "google_play_clicked",
      "demo_started",
      "demo_progress_viewed",
      "demo_ai_taskbook_used",
      "demo_evaluation_viewed",
      "demo_completed",
      "task_book_demo_started",
      "task_book_demo_completed",
      "signup_clicked",
      "pricing_viewed",
    ]);
  });

  it("accepts only allowlisted event names", () => {
    expect(isMarketingEvent("demo_started")).toBe(true);
    expect(isMarketingEvent("approve_evaluation")).toBe(false);
    expect(isMarketingEvent("")).toBe(false);
  });
});

it("keeps department attribution limited to supported sources", () => {
  for (const source of ["homepage", "task-book-demo", "pricing", "starter-kit-2027", "ems-ce-planner-2027", "digital-task-books"]) {
    expect(acquisitionSource(source)).toBe(source);
  }
  expect(acquisitionSource("arbitrary input")).toBeNull();
  expect(acquisitionSource(null)).toBeNull();
});
