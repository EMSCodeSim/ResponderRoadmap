-- Internal read-only report; run against the production database after schema deployment.
-- No member identifiers or training content are returned.
-- First approval is derived from the existing durable audit trail, with
-- current approved sheets as a fallback. Repeated approvals count once.
WITH attributed AS (
 SELECT id, "createdAt" FROM "Department"
 WHERE "acquisitionSource" = 'ems-ce-planner-2027'
), approvals AS (
 SELECT a."departmentId", a."timestamp" AS approved_at
 FROM "AuditLog" a JOIN attributed d ON d.id=a."departmentId"
 WHERE a.action IN ('training_sheet.instructor_approved','training_sheet.instructor_approval_repaired')
 AND a."entityType"='TrainingClass' AND a."timestamp">=d."createdAt"
 UNION ALL
 SELECT c."departmentId", c."instructorApprovedAt"
 FROM "TrainingClass" c JOIN attributed d ON d.id=c."departmentId"
 WHERE c.status='COMPLETE' AND c."instructorApprovedAt">=d."createdAt"
), first_approval AS (
 SELECT "departmentId", MIN(approved_at) AS first_approved_at
 FROM approvals GROUP BY "departmentId"
)
SELECT COUNT(*) AS registered_departments,
 COUNT(f."departmentId") AS departments_with_first_approved_sheet,
 ROUND(100.0*COUNT(f."departmentId")/NULLIF(COUNT(*),0),2) AS activation_percent
FROM attributed d LEFT JOIN first_approval f ON f."departmentId"=d.id;
