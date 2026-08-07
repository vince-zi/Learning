-- ============================================================
-- learniny-system: Goal Period Estimated Days
-- 周期预计天数到下一节点（仅展示用）
-- ============================================================

ALTER TABLE goal_periods
  ADD COLUMN IF NOT EXISTS estimated_days_to_next_node INTEGER;
