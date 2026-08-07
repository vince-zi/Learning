-- ============================================================
-- Migration 020: decision_logs — 学习决策审计日志
--
-- 记录每一次学习决策的完整链路：
--   输入数据 → 规则判定 → 推荐结果 → 用户选择
--
-- 原则：
-- - 日志不可变（只 insert，不 update/delete）
-- - 每行对应一次决策事件
-- - 支持按用户、会话、类别查询
-- ============================================================

-- 1. 决策日志主表
CREATE TABLE IF NOT EXISTS decision_logs (
  id            TEXT PRIMARY KEY,                  -- "dlog_" + 36进制时间戳 + 随机 + 序号
  user_id       UUID REFERENCES users(id) ON DELETE CASCADE,
  session_id    UUID REFERENCES learning_sessions(id) ON DELETE SET NULL,
  timestamp     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source        TEXT NOT NULL CHECK (source IN ('engine', 'llm', 'user')),
  category      TEXT NOT NULL CHECK (category IN (
                  'daily_recommendation',
                  'mastery_change',
                  'difficulty_adjustment',
                  'session_action',
                  'review_schedule',
                  'user_override',
                  'scaffold_change'
                )),
  action        TEXT NOT NULL,
  reason        TEXT NOT NULL,
  input_snapshot     JSONB,
  alternatives       TEXT[],
  knowledge_node_id  TEXT,
  error_record_id    UUID REFERENCES error_records(id) ON DELETE SET NULL,
  metadata           JSONB,

  -- 记录不可变
  CONSTRAINT decision_logs_no_update CHECK (true) -- 仅文档作用；实际约束在应用层
);

-- 2. 查询索引
-- 按用户 + 时间排序（最常用）
CREATE INDEX IF NOT EXISTS idx_decision_logs_user_time
  ON decision_logs (user_id, timestamp DESC);

-- 按会话查询
CREATE INDEX IF NOT EXISTS idx_decision_logs_session
  ON decision_logs (session_id);

-- 按类别筛选
CREATE INDEX IF NOT EXISTS idx_decision_logs_category
  ON decision_logs (category, timestamp DESC);

-- 按动作筛选
CREATE INDEX IF NOT EXISTS idx_decision_logs_action
  ON decision_logs (user_id, action);

-- 3. 启用 RLS
ALTER TABLE decision_logs ENABLE ROW LEVEL SECURITY;

-- 用户只能读取自己的决策日志
DROP POLICY IF EXISTS "Users can read own decision logs" ON decision_logs;
CREATE POLICY "Users can read own decision logs"
  ON decision_logs
  FOR SELECT
  USING (user_id = auth.uid()::UUID);

-- 服务端角色可以插入
DROP POLICY IF EXISTS "Server can insert decision logs" ON decision_logs;
CREATE POLICY "Server can insert decision logs"
  ON decision_logs
  FOR INSERT
  WITH CHECK (true);

-- 禁止普通用户插入（由服务端 API 控制）
