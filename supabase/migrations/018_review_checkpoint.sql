-- ============================================================
-- 018: Canonical review checkpoint
--
-- Keep review progress separate from error_pattern. The latter describes
-- the error itself; it should not also carry a ':stage-1' state suffix.
-- ============================================================

ALTER TABLE public.error_records
  ADD COLUMN IF NOT EXISTS review_checkpoint TEXT,
  ADD COLUMN IF NOT EXISTS review_goal_sync_pending BOOLEAN DEFAULT FALSE;

-- Backfill old rows before making the new field required.
UPDATE public.error_records
SET review_checkpoint = CASE
  WHEN noted_by_user = TRUE THEN 'mastered'
  WHEN error_pattern LIKE '%:stage-1' THEN 'transfer'
  WHEN COALESCE(mastery_level, 0) > 0
    AND next_review_at IS NOT NULL
    AND next_review_at > NOW() THEN 'scheduled'
  ELSE 'correction'
END
WHERE review_checkpoint IS NULL
   OR review_checkpoint NOT IN ('correction', 'transfer', 'scheduled', 'mastered');

UPDATE public.error_records
SET review_goal_sync_pending = FALSE
WHERE review_goal_sync_pending IS NULL;

ALTER TABLE public.error_records
  ALTER COLUMN review_checkpoint SET DEFAULT 'correction',
  ALTER COLUMN review_checkpoint SET NOT NULL,
  ALTER COLUMN review_goal_sync_pending SET DEFAULT FALSE,
  ALTER COLUMN review_goal_sync_pending SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'error_records_review_checkpoint_check'
  ) THEN
    ALTER TABLE public.error_records
      ADD CONSTRAINT error_records_review_checkpoint_check
      CHECK (review_checkpoint IN ('correction', 'transfer', 'scheduled', 'mastered'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_error_records_review_checkpoint
  ON public.error_records (user_id, review_checkpoint, next_review_at);

CREATE INDEX IF NOT EXISTS idx_error_records_review_goal_sync_pending
  ON public.error_records (user_id, review_goal_sync_pending)
  WHERE review_goal_sync_pending = TRUE;

COMMENT ON COLUMN public.error_records.review_checkpoint IS
  'Canonical review state: correction, transfer, scheduled, or mastered.';
