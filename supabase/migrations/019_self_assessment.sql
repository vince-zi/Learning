-- ============================================================
-- 019: Self-assessment for review results
--
-- Adds a user-facing review self-assessment to error_records.
-- Values: 'forgot' (不认识) | 'vague' (有印象) | 'mastered' (已掌握)
-- Drives differentiated spaced repetition intervals.
-- ============================================================

ALTER TABLE public.error_records
  ADD COLUMN IF NOT EXISTS self_assessment TEXT;

COMMENT ON COLUMN public.error_records.self_assessment IS
  'User self-assessment after review: forgot (不认识), vague (有印象), or mastered (已掌握). Drives review interval.';
