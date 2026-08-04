-- Keep the Stage 1 prompt and its accepted answers together as one atomic value.
-- New code reads this field first; review_scenario remains only for legacy records.
ALTER TABLE error_records
  ADD COLUMN IF NOT EXISTS review_challenge JSONB;

CREATE INDEX IF NOT EXISTS idx_error_records_review_challenge
  ON error_records USING GIN (review_challenge);
