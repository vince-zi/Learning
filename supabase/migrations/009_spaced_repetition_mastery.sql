-- ============================================================
-- 009: Spaced Repetition & Mastery Level for Error Records
-- 将二元消除改为“掌握度”与间隔复习（1天、3天、7天）
-- ============================================================

ALTER TABLE error_records
  ADD COLUMN IF NOT EXISTS mastery_level INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_review_at TIMESTAMPTZ DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS last_reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_error_records_next_review
  ON error_records (user_id, next_review_at, noted_by_user);
