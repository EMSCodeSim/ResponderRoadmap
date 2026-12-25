-- Internal read-only aggregate cohort report. No personal or training record data is returned.
-- A registration is a new department attributed to the digital Task Book landing page.
-- An actual Task Book assignment (not a standalone training task) and an instructor-approved
-- Training Sheet are independent activation milestones. Count each department at most once.
WITH cohort AS (
  SELECT id, "createdAt" FROM "Department"
  WHERE "acquisitionSource" = 'digital-task-books'
), assignments AS (
  SELECT a."departmentId", a."timestamp" AS assigned_at
  FROM "AuditLog" a JOIN cohort d ON d.id = a."departmentId"
  WHERE a.action = 'assignment.created' AND a."entityType" = 'TaskBookAssignment'
    AND a."timestamp" >= d."createdAt"
    AND a."detailsJson"::jsonb ->> 'assignmentKind' = 'TASK_BOOK'
  UNION ALL
  SELECT a."departmentId", a."createdAt"
  FROM "TaskBookAssignment" a JOIN cohort d ON d.id = a."departmentId"
  JOIN "TaskBookVersion" v ON v.id = a."versionId"
  JOIN "TaskBookTemplate" t ON t.id = v."templateId"
  WHERE t."templateKind" <> 'TRAINING_TASK' AND a."createdAt" >= d."createdAt"
), first_assignment AS (
  SELECT "departmentId", MIN(assigned_at) AS first_assigned_at
  FROM assignments GROUP BY "departmentId"
), approvals AS (
  SELECT a."departmentId", a."timestamp" AS approved_at
  FROM "AuditLog" a JOIN cohort d ON d.id = a."departmentId"
  WHERE a.action IN ('training_sheet.instructor_approved','training_sheet.instructor_approval_repaired')
    AND a."entityType" = 'TrainingClass' AND a."timestamp" >= d."createdAt"
  UNION ALL
  SELECT c."departmentId", c."instructorApprovedAt"
  FROM "TrainingClass" c JOIN cohort d ON d.id = c."departmentId"
  WHERE c.status = 'COMPLETE' AND c."instructorApprovedAt" >= d."createdAt"
), first_approval AS (
  SELECT "departmentId", MIN(approved_at) AS first_approved_at
  FROM approvals GROUP BY "departmentId"
)
SELECT COUNT(*) AS registered_departments,
  COUNT(a."departmentId") AS departments_with_first_task_book_assignment,
  ROUND(100.0 * COUNT(a."departmentId") / NULLIF(COUNT(*), 0), 2) AS task_book_activation_percent,
  COUNT(s."departmentId") AS departments_with_first_approved_sheet,
  ROUND(100.0 * COUNT(s."departmentId") / NULLIF(COUNT(*), 0), 2) AS sheet_activation_percent
FROM cohort d
LEFT JOIN first_assignment a ON a."departmentId" = d.id
LEFT JOIN first_approval s ON s."departmentId" = d.id;
