-- Read-only. Public events are indicative, not unique people.
-- Starts/completions are deduplicated per page load. Signups below are actual departments.
SELECT day, event, count FROM "PublicEventTotal"
WHERE event IN ('task_book_demo_started','task_book_demo_completed','signup_clicked','pricing_viewed')
ORDER BY day DESC, event;

-- Registration cohorts. Each department counts once, even if a sheet was later deleted.
WITH cohort AS (
  SELECT id, "createdAt", "acquisitionSource" FROM "Department"
  WHERE "acquisitionSource" IN ('homepage','pricing','task-book-demo')
), first_sheet AS (
  SELECT "departmentId", MIN("timestamp") AS created FROM "AuditLog"
  WHERE action = 'class.created' AND "entityType" = 'TrainingClass'
  GROUP BY "departmentId"
)
SELECT d."acquisitionSource" AS source, COUNT(*) AS registrations,
       COUNT(s.created) AS first_training_sheets,
       ROUND(100.0 * COUNT(s.created) / COUNT(*), 1) AS percent_started
FROM cohort d LEFT JOIN first_sheet s ON s."departmentId" = d.id AND s.created >= d."createdAt"
GROUP BY d."acquisitionSource";
