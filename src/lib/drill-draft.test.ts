import { describe, expect, it } from "vitest";
import { drillDraftHref, readDrillDraft } from "./drill-draft";

describe("Create Drill draft", () => {
  it("opens a review form and round trips only the supplied members", () => {
    const href = drillDraftHref("RIT: handoff & follow-up", ["m-2", "m-4", "m-2"]);
    expect(href?.split("#")[0]).toBe("/assignments/new");
    const hash = href?.split("#")[1] ?? "";
    expect(readDrillDraft(hash, ["m-1", "m-2", "m-4", "m-5"])).toEqual({
      title: "RIT: handoff & follow-up",
      membershipIds: ["m-2", "m-4"],
    });
  });

  it("does not select inactive or out-of-department recipients even when requested", () => {
    expect(readDrillDraft("#drill=Radio&member=active&member=outside&member=inactive", ["active"]))
      .toEqual({ title: "Radio", membershipIds: ["active"] });
    expect(readDrillDraft("#drill=Radio&member=outside", ["active"])).toEqual({ title: "Radio", membershipIds: [] });
  });

  it("does not prefill normal create links or advertise empty gaps", () => {
    expect(readDrillDraft("#member=active", ["active"])).toBeNull();
    expect(drillDraftHref("Radio", [])).toBeNull();
    expect(drillDraftHref("   ", ["active"])).toBeNull();
  });
});
