import type { AssignmentGrading } from "@/lib/assignment-grading";

const formatLabel: Record<string, string> = {
  PASS_FAIL: "Pass or fail",
  PERCENT: "Percentage (0–100%)",
  LETTER_GRADE: "Letter grade",
  SCORE_1_10: "Whole number (1–10)",
  NUMBER: "Number",
  TEXT: "Text",
  CHECKBOX: "Yes or no",
};

export function AssignmentGradingPreview({ grading, error }: {
  grading: AssignmentGrading | null;
  error: boolean;
}) {
  return <div aria-live="polite" aria-atomic="true" className={grading || error ? undefined : "sr-only"}>
    {error ? <p className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      This grading system has no usable score fields for an Assignment. Choose a different system or select No grading system.
    </p> : grading ? <div className="rounded-md border border-navy-200 bg-navy-50/70 p-3">
      <h3 className="text-sm font-bold text-navy-950">What the evaluator will enter</h3>
      <ul className="mt-2 space-y-2">
        {grading.fields.map((field) => <li key={field.id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
          <span className="break-words font-semibold text-navy-900">{field.label}</span>
          <span className={field.required ? "font-semibold text-navy-800" : "text-navy-600"}>{field.required ? "Required" : "Optional"}</span>
          {formatLabel[field.type] ? <span className="text-navy-600">· {formatLabel[field.type]}</span> : null}
          {field.minimum !== undefined ? <span className="text-navy-700">· {field.minimum}% to pass</span> : null}
        </li>)}
      </ul>
    </div> : null}
  </div>;
}
