ALTER TABLE "TaskBookAssignment" ADD COLUMN IF NOT EXISTS "gradingSnapshotJson" TEXT;
ALTER TABLE "EvaluationAttempt" ADD COLUMN IF NOT EXISTS "gradingValuesJson" TEXT;
