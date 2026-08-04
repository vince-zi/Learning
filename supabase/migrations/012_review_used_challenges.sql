-- ============================================================
-- learniny-system: Review Challenge Anti-Repeat
-- 错题复习挑战去重 — 记录每道错题已用过的题目，出题不再重复
-- ============================================================

ALTER TABLE error_records
  ADD COLUMN IF NOT EXISTS used_challenges TEXT[] DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_error_records_used
  ON error_records (user_id, used_challenges);
