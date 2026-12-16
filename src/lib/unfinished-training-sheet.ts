export function isUnfinishedTrainingSheet(sheet: {
  status: string;
  rmsStatus: string;
  instructorApprovedAt?: unknown;
  rmsEnteredAt?: unknown;
}) {
  return (sheet.status === "DRAFT" || sheet.status === "ACTIVE")
    && sheet.rmsStatus === "NOT_READY"
    && !sheet.instructorApprovedAt
    && !sheet.rmsEnteredAt;
}
