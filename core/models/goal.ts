// ============================================================
// Core Layer: Goal System Types
// 目标管理系统 — 知识快照 / 目标周期 / 每日承诺 / 记录 / 校准
//
// 设计原则：
// - 目标由"知识量 → 配额 → 目标"正推，而非由终点倒推
// - 每天只有一条承诺（DailyCommitment），这是对用户唯一有效的单位
// - 掌握度是 0→1 连续量，非二元；完成后进入间隔重复队列
// ============================================================

import type { CefrLevel, EmotionalState } from './learner'

// ============================================================
// 知识快照 — 目标建立的输入（LLM 感知的数字化落点）
// ============================================================

export interface KnowledgeSnapshot {
  cefrLevel: CefrLevel
  knownVocabularySize: number
  masteryByNode: Record<string, number>   // 节点 ID → 掌握度 0-1
  errorTypes: string[]                     // 近期的错误类型
  recentCompletionRate: number             // 近 7 天加权完成率 0-1
  avgSessionMinutes: number
  emotionalState: EmotionalState
}

// ============================================================
// 目标周期
// ============================================================

export interface KnowledgeGoal {
  nodeId: string
  targetMastery: number   // 默认 0.8
}

export interface OutputGoal {
  targetSentences: number   // 周期内累计有效产出句数
}

export interface ReviewGoal {
  targetReviews: number     // 周期内间隔重复复习次数
}

// 配额档位（需求1 分桶判定）：最低 1 / 低 2 / 中 3 / 高 4 单元（高=封顶）
export type GoalTier = 'lowest' | 'low' | 'medium' | 'high'

export interface DailyQuota {
  tier: GoalTier            // 当前档位
  units: number             // 每日单元数（1-4，履约判定的计数单位）
  minutes: number           // units × 13 分钟
  newMinutes: number        // 新知份额（60%）
  reviewMinutes: number     // 复习份额（40%）
}

export type GoalStatus = 'active' | 'completed' | 'abandoned'

export interface GoalPeriod {
  id: string
  userId: string
  horizonDays: number        // 默认 14
  startDate: string          // YYYY-MM-DD
  endDate: string            // YYYY-MM-DD
  status: GoalStatus
  knowledgeGoals: KnowledgeGoal[]
  outputGoals: OutputGoal
  reviewGoals: ReviewGoal
  dailyQuota: DailyQuota
  estimatedDaysToNextNode?: number   // 预计天数到下一节点（仅展示，禁止反推加压）
  createdAt: string
  completedAt?: string
}

// ============================================================
// 每日承诺 — 唯一对用户有效的目标单位
// ============================================================

export type CommitmentStatus = 'pending' | 'completed' | 'adjusted' | 'missed'

export type CommitmentAdjustReason =
  | 'emotion'        // 情绪实时降档
  | 'streak-miss'    // 连续未完成自动降档
  | 'none'

export type CommitmentTaskType = 'review' | 'new_questions' | 'output' | 'practice'

export interface CommitmentTask {
  type: CommitmentTaskType
  nodeId: string
  title: string
  description: string
  prompt?: string             // 问题模板（来自知识图谱发现路径）
  expectedMinutes: number
}

export interface DailyCommitment {
  id: string
  userId: string
  goalPeriodId: string
  date: string               // YYYY-MM-DD
  quotaMinutes: number
  status: CommitmentStatus
  adjustReason: CommitmentAdjustReason
  tasks: CommitmentTask[]
  completedAt?: string
  createdAt: string
}

// ============================================================
// 会话记录 — 校准闭环的数据原料
// ============================================================

export type GoalSessionType = 'new' | 'review' | 'mixed'

export interface GoalSessionRecord {
  id: string
  userId: string
  goalPeriodId: string
  commitmentId: string
  sessionId?: string
  recordType: GoalSessionType
  nodeId: string
  plannedMinutes: number
  actualMinutes: number
  completed: boolean
  structuralScore: number    // 本地结构检验 0-1
  qualityScore: number       // 诊断质量分 0-1
  masteryDelta: number       // 本次对节点掌握度的增量
  sentencesProduced: number
  errorTypes: string[]
  emotionalState: EmotionalState
  createdAt: string
}

// ============================================================
// 节点掌握度 & 复习队列（间隔重复 1/3/7/14）
// ============================================================

export type NodeMasteryStatus = 'explored' | 'next' | 'locked'

export interface NodeMastery {
  userId: string
  nodeId: string
  mastery: number            // 0-1
  reviewsCompleted: number
  status: NodeMasteryStatus
  updatedAt: string
}

export interface ReviewScheduleItem {
  userId: string
  nodeId: string
  dueAt: string              // ISO 时间
  intervalDays: number       // 1 → 3 → 7 → 14
  repetitions: number
  lastReviewedAt?: string
}

// ============================================================
// 校准状态 — 系统自我修正的结果
// ============================================================

export interface CalibrationState {
  userId: string
  cefrLevel: CefrLevel
  speedFactor: number          // 实际节点速率 ÷ 预估速率
  quotaMultiplier: number      // 0.6 ~ 1.5
  recentCompletionRate: number // 加权完成率
  avgSessionMinutes: number
  weekendFactor: number        // 周末配额系数
  updatedAt: string
}
