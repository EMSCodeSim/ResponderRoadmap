-- Current-state funnel, grouped by registration month. No member PII.
WITH progress AS (
 SELECT d.id, date_trunc('month', d."createdAt") AS cohort,
  (coalesce(d."agencyType",'') <> '' AND CASE WHEN jsonb_typeof(d."operationalCapabilitiesJson"::jsonb) = 'array' THEN jsonb_array_length(d."operationalCapabilitiesJson"::jsonb)>0 ELSE false END
    AND EXISTS (SELECT 1 FROM "ActivityEvent" e WHERE e."departmentId"=d.id AND e.type='ONBOARDING_DEPARTMENT_PROFILE_CONFIRMED')) AS configured,
  (SELECT count(*) FROM "DepartmentMembership" m WHERE m."departmentId"=d.id AND m.status='ACTIVE') > 1 AS members,
  EXISTS (SELECT 1 FROM "TrainingSheetTemplate" t WHERE t."departmentId"=d.id AND NOT t.archived) AS categories,
  EXISTS (SELECT 1 FROM "TrainingClass" c WHERE c."departmentId"=d.id) AS sheet,
  EXISTS (SELECT 1 FROM "TrainingClass" c JOIN "ActivityEvent" e ON e."departmentId"=d.id AND e."referenceId"=c.id AND e.type='ONBOARDING_TRANSCRIPT_REVIEW' AND e.timestamp>=c."instructorApprovedAt"
    WHERE c."departmentId"=d.id AND c.status='COMPLETE' AND c."instructorApprovedAt" IS NOT NULL
    AND EXISTS (SELECT 1 FROM "TrainingClassEnrollment" r JOIN "DepartmentMembership" m ON m.id=r."membershipId" AND m."departmentId"=d.id WHERE r."classId"=c.id AND r.attendance='PRESENT')) AS reviewed
 FROM "Department" d
)
SELECT cohort, count(*) AS registered,
 count(*) FILTER (WHERE configured) AS configured,
 count(*) FILTER (WHERE configured AND members) AS members_added,
 count(*) FILTER (WHERE configured AND members AND categories) AS categories_configured,
 count(*) FILTER (WHERE configured AND members AND categories AND sheet) AS sheet_created,
 count(*) FILTER (WHERE configured AND members AND categories AND sheet AND reviewed) AS activated,
 round(100.0*count(*) FILTER (WHERE configured AND members AND categories AND sheet AND reviewed)/nullif(count(*),0),2) AS activation_percent
FROM progress GROUP BY cohort ORDER BY cohort DESC;
