import { createAssignmentPath } from "./routes";

const MAX_TITLE_LENGTH = 180;

/** URL fragment keeps draft member IDs out of HTTP requests and server logs. */
export function drillDraftHref(skillTitle: string, membershipIds: string[]) {
  const title = skillTitle.trim().slice(0, MAX_TITLE_LENGTH);
  const ids = [...new Set(membershipIds.filter(Boolean))];
  if (!title || !ids.length) return null;
  const params = new URLSearchParams({ drill: title });
  ids.forEach((id) => params.append("member", id));
  return `${createAssignmentPath()}#${params}`;
}

export function readDrillDraft(fragment: string, activeMembershipIds: string[]) {
  const params = new URLSearchParams(fragment.replace(/^#/, ""));
  const title = params.get("drill")?.trim().slice(0, MAX_TITLE_LENGTH);
  if (!title) return null;
  const active = new Set(activeMembershipIds);
  const membershipIds = [...new Set(params.getAll("member").filter((id) => active.has(id)))];
  return { title, membershipIds };
}
