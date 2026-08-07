-- ============================================================
-- 021: First-phase learning evidence and profile state
--
-- Additive only. Existing rows and legacy columns remain readable.
-- This migration is intentionally not pushed to a remote database by the
-- application; apply it through the project's normal Supabase workflow.
-- ============================================================

ALTER TABLE public.error_records
  ADD COLUMN IF NOT EXISTS weakness_key TEXT,
  ADD COLUMN IF NOT EXISTS knowledge_node_id TEXT,
  ADD COLUMN IF NOT EXISTS error_category TEXT NOT NULL DEFAULT 'unknown',
  ADD COLUMN IF NOT EXISTS hint_level INTEGER,
  ADD COLUMN IF NOT EXISTS saw_full_answer BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS assisted_success BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS independent_success BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS transfer_passed BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS occurrence_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS attempt_count INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS assisted_correct_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS independent_correct_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS transfer_pass_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS consecutive_errors INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS consecutive_independent_correct INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS average_hint_level NUMERIC NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_practiced_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS evidence_completeness TEXT NOT NULL DEFAULT 'legacy',
  ADD COLUMN IF NOT EXISTS operation_id TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE public.error_records
  DROP CONSTRAINT IF EXISTS error_records_error_category_check,
  ADD CONSTRAINT error_records_error_category_check
    CHECK (error_category IN (
      'vocabulary', 'grammar', 'word_order', 'meaning',
      'listening', 'pronunciation', 'spelling', 'unknown'
    )),
  DROP CONSTRAINT IF EXISTS error_records_hint_level_check,
  ADD CONSTRAINT error_records_hint_level_check
    CHECK (hint_level IS NULL OR hint_level BETWEEN 0 AND 3),
  DROP CONSTRAINT IF EXISTS error_records_evidence_completeness_check,
  ADD CONSTRAINT error_records_evidence_completeness_check
    CHECK (evidence_completeness IN ('legacy', 'partial', 'complete'));

UPDATE public.error_records
SET last_error_at = COALESCE(last_error_at, created_at),
    last_practiced_at = COALESCE(last_practiced_at, last_reviewed_at, created_at),
    updated_at = COALESCE(updated_at, created_at)
WHERE last_error_at IS NULL OR last_practiced_at IS NULL OR updated_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_error_records_weakness_key
  ON public.error_records (user_id, weakness_key);

CREATE INDEX IF NOT EXISTS idx_error_records_knowledge_node
  ON public.error_records (user_id, knowledge_node_id, error_category);

CREATE UNIQUE INDEX IF NOT EXISTS idx_error_records_operation
  ON public.error_records (user_id, operation_id)
  WHERE operation_id IS NOT NULL;

ALTER TABLE public.english_learner_profiles
  ADD COLUMN IF NOT EXISTS profile_schema_version INTEGER NOT NULL DEFAULT 2,
  ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS learning_state JSONB NOT NULL DEFAULT '{}';
