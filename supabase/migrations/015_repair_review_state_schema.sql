-- ============================================================
-- 015: Repair review state schema drift
--
-- Some production environments received the goal-system migrations
-- without the earlier error-record review columns. Keep this repair
-- migration additive and idempotent so it can safely run against both
-- old and current databases.
-- ============================================================

ALTER TABLE public.error_records
  ADD COLUMN IF NOT EXISTS explanation TEXT,
  ADD COLUMN IF NOT EXISTS review_scenario TEXT,
  ADD COLUMN IF NOT EXISTS review_challenge JSONB,
  ADD COLUMN IF NOT EXISTS mastery_level INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_review_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS last_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS used_challenges TEXT[] DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_error_records_review_challenge
  ON public.error_records USING GIN (review_challenge);

CREATE INDEX IF NOT EXISTS idx_error_records_next_review
  ON public.error_records (user_id, next_review_at, noted_by_user);

CREATE INDEX IF NOT EXISTS idx_error_records_used
  ON public.error_records (user_id, used_challenges);
