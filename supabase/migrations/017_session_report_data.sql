-- ============================================================
-- learniny-system: structured end-of-session report
-- 保存结算报告的事实、证据、掌握状态和下一步，避免历史报告只剩一段摘要。
-- ============================================================

ALTER TABLE public.discoveries
  ADD COLUMN IF NOT EXISTS report_data JSONB;

COMMENT ON COLUMN public.discoveries.report_data IS
  'Versioned session settlement report: deterministic facts plus bounded narrative.';

