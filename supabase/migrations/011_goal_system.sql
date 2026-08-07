-- ============================================================
-- learniny-system: Goal System Migration
-- 目标管理系统 — 周期 / 每日承诺 / 会话记录 / 掌握度 / 复习队列 / 校准
--
-- 设计：目标由"知识量 → 配额 → 目标"正推，每天一条承诺，
-- 掌握度 0→1 连续量，间隔重复 1/3/7/14 天。
-- ============================================================

-- ============================================================
-- 1. 目标周期表
-- ============================================================
CREATE TYPE goal_status AS ENUM ('active', 'completed', 'abandoned');

CREATE TABLE goal_periods (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  horizon_days INTEGER DEFAULT 14,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status goal_status DEFAULT 'active',
  knowledge_goals JSONB DEFAULT '[]',       -- 知识目标数组
  output_goals JSONB DEFAULT '{}',          -- 产出目标
  review_goals JSONB DEFAULT '{}',          -- 复习目标
  daily_quota JSONB DEFAULT '{}',           -- 每日配额明细
  created_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_goal_periods_user_id ON goal_periods(user_id);
CREATE INDEX IF NOT EXISTS idx_goal_periods_status ON goal_periods(user_id, status);

-- ============================================================
-- 2. 每日承诺表（唯一对用户有效的目标单位）
-- ============================================================
CREATE TYPE commitment_status AS ENUM ('pending', 'completed', 'adjusted', 'missed');

CREATE TABLE daily_commitments (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  goal_period_id TEXT NOT NULL REFERENCES goal_periods(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  quota_minutes INTEGER NOT NULL DEFAULT 15,
  status commitment_status DEFAULT 'pending',
  adjust_reason TEXT DEFAULT 'none',        -- 降档原因
  tasks JSONB DEFAULT '[]',                 -- 任务数组
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_commitments_user_date ON daily_commitments(user_id, date);
CREATE INDEX IF NOT EXISTS idx_commitments_period ON daily_commitments(goal_period_id);

-- ============================================================
-- 3. 目标会话记录表（校准闭环的数据原料）
-- ============================================================
CREATE TABLE goal_session_records (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  goal_period_id TEXT NOT NULL REFERENCES goal_periods(id) ON DELETE CASCADE,
  commitment_id TEXT REFERENCES daily_commitments(id) ON DELETE SET NULL,
  session_id TEXT REFERENCES learning_sessions(id) ON DELETE SET NULL,
  record_type TEXT DEFAULT 'new',           -- 'new' | 'review' | 'mixed'
  node_id TEXT,
  planned_minutes INTEGER DEFAULT 0,
  actual_minutes INTEGER DEFAULT 0,
  completed BOOLEAN DEFAULT false,
  structural_score REAL DEFAULT 0,          -- 本地结构检验 0-1
  quality_score REAL DEFAULT 0,             -- 诊断质量分 0-1
  mastery_delta REAL DEFAULT 0,             -- 本次对节点掌握度的增量
  sentences_produced INTEGER DEFAULT 0,
  error_types TEXT[] DEFAULT '{}',
  emotional_state TEXT DEFAULT 'confident',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_goal_records_user_id ON goal_session_records(user_id);
CREATE INDEX IF NOT EXISTS idx_goal_records_period ON goal_session_records(goal_period_id);
CREATE INDEX IF NOT EXISTS idx_goal_records_commitment ON goal_session_records(commitment_id);

-- ============================================================
-- 4. 节点掌握度表（0→1 连续量）
-- ============================================================
CREATE TABLE node_mastery (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  mastery REAL DEFAULT 0,
  reviews_completed INTEGER DEFAULT 0,
  status TEXT DEFAULT 'next',               -- 'explored' | 'next' | 'locked'
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, node_id)
);

-- ============================================================
-- 5. 复习队列表（间隔重复 1/3/7/14）
-- ============================================================
CREATE TABLE review_queue (
  id TEXT PRIMARY KEY DEFAULT uuid_generate_v4()::text,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  interval_days INTEGER DEFAULT 1,
  repetitions INTEGER DEFAULT 0,
  last_reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_review_queue_due ON review_queue(user_id, due_at);

-- ============================================================
-- 6. 校准状态表（系统自我修正的结果）
-- ============================================================
CREATE TABLE calibration_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  cefr_level VARCHAR(4) DEFAULT 'A1',
  speed_factor REAL DEFAULT 1,
  quota_multiplier REAL DEFAULT 1,
  recent_completion_rate REAL DEFAULT 0.5,
  avg_session_minutes REAL DEFAULT 0,
  weekend_factor REAL DEFAULT 1,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 7. RLS（沿用项目 MVP 模式：匿名用户开放访问）
-- ============================================================
ALTER TABLE goal_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE daily_commitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE goal_session_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE node_mastery ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE calibration_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow all on goal_periods" ON goal_periods FOR ALL USING (true);
CREATE POLICY "Allow all on daily_commitments" ON daily_commitments FOR ALL USING (true);
CREATE POLICY "Allow all on goal_session_records" ON goal_session_records FOR ALL USING (true);
CREATE POLICY "Allow all on node_mastery" ON node_mastery FOR ALL USING (true);
CREATE POLICY "Allow all on review_queue" ON review_queue FOR ALL USING (true);
CREATE POLICY "Allow all on calibration_state" ON calibration_state FOR ALL USING (true);
