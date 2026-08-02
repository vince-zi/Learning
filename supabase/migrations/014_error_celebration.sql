-- ============================================================
-- learniny-system: Error Celebration & Regression
-- 模式追踪：彩蛋庆祝标记 + 旧习惯复发标记
-- ============================================================

ALTER TABLE error_records
  ADD COLUMN IF NOT EXISTS celebrated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS regressed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_error_records_celebrated
  ON error_records (user_id, error_type, celebrated_at);
