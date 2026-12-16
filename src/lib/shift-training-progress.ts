export type TrainingProgressMember = {
  memberId: string;
  memberName: string;
  shift: string | null;
  trainingHoursByCategory: Record<string, { actual: number; target: number }>;
  topicCoverage: Array<{
    templateId: string;
    templateTitle: string;
    topic: string;
    practiceCount: number;
    passCount: number;
    followUpCount: number;
  }>;
};

type ProgressDetail = {
  id: string;
  name: string;
  shift: string;
  met: boolean;
  detail: string;
};

function shiftName(shift: string | null) {
  const name = shift?.trim();
  if (!name) return "No shift assigned";
  const letter = /^(?:shift\s+)?([abc])(?:\s*shift)?$/i.exec(name)?.[1];
  return letter ? `Shift ${letter.toUpperCase()}` : name;
}

type ProgressRequirement = {
  id: string;
  label: string;
  kind: "hours" | "skill";
  members: ProgressDetail[];
  skillTitle?: string;
};

export function summarizeShiftTrainingProgress(rows: TrainingProgressMember[]) {
  const requirements = new Map<string, ProgressRequirement>();
  const shiftLabels = new Map<string, string>();
  for (const member of rows) {
    const shift = shiftName(member.shift);
    const shiftKey = member.shift?.trim() ? `shift:${shift.toLowerCase()}` : "unassigned";
    if (!shiftLabels.has(shiftKey)) shiftLabels.set(shiftKey, shift);
    const person = { id: member.memberId, name: member.memberName, shift: shiftKey };
    function add(id: string, label: string, kind: ProgressRequirement["kind"], met: boolean, detail: string, skillTitle?: string) {
      const entry = requirements.get(id) || { id, label, kind, members: [], skillTitle };
      entry.members.push({ ...person, met, detail });
      requirements.set(id, entry);
    }
    for (const [category, { actual, target }] of Object.entries(member.trainingHoursByCategory)) {
      if (target <= 0) continue;
      add(`hours:${category}`, `${category.replaceAll("_", " ")} hours`, "hours", actual >= target, `${actual} of ${target} hours`);
    }
    for (const topic of member.topicCoverage) {
      const followUp = topic.followUpCount > 0;
      const met = !followUp && topic.passCount > 0;
      const detail = followUp ? "Evaluation follow-up flagged" : met ? "Passing result recorded" : topic.practiceCount ? "Practiced; no passing result recorded" : "No practice recorded";
      add(JSON.stringify(["skill", topic.templateId, topic.topic.toLowerCase().replace(/\s+/g, " ").trim()]), `${topic.topic} · ${topic.templateTitle}`, "skill", met, detail, topic.topic);
    }
  }
  const shifts = [...shiftLabels.entries()].sort(([a], [b]) => a === "unassigned" ? 1 : b === "unassigned" ? -1 : a.localeCompare(b, undefined, { numeric: true }));
  return [...requirements.values()]
    .sort((a, b) => b.members.filter((m) => !m.met).length - a.members.filter((m) => !m.met).length || a.label.localeCompare(b.label))
    .map(({ members, ...requirement }) => {
      const byShift = new Map<string, ProgressDetail[]>();
      for (const member of members) {
        const group = byShift.get(member.shift) ?? [];
        group.push(member);
        byShift.set(member.shift, group);
      }
      return { ...requirement, shifts: shifts.map(([key, label]) => {
        const roster = (byShift.get(key) ?? []).sort((a, b) => Number(a.met) - Number(b.met) || a.name.localeCompare(b.name));
        return { key, label, expected: roster.length, met: roster.filter((member) => member.met).length, members: roster };
      }) };
    });
}
