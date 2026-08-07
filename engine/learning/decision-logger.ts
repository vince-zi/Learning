// ============================================================
// Engine Layer: Decision Logger (决策审计日志)
//
// 记录每一次学习决策的完整链路：
//   输入数据 → 规则判定 → 输出推荐 → 用户选择
//
// 用途：
// - 调试：为什么系统推荐了 A 而不是 B？
// - 优化：用户实际行为 vs 系统推荐，调整规则阈值
// - 透明：每个自动决策都有可追溯的理由
//
// 设计原则：
// - 决策日志不依赖数据库 —— 纯内存/本地存储
// - 上层（API / 组件）负责持久化到 decision_logs 表
// - 日志条目不可变 —— 创建后只读
// ============================================================

import type { LearningAction } from './learning-actions'
import type { MasteryLevel } from './mastery-machine'
import type { Recommendation, RecommendationInput } from './recommendation-engine'

// ============================================================
// 日志条目类型
// ============================================================

/** 决策来源 —— 谁做出的决策 */
export type DecisionSource = 'engine' | 'llm' | 'user'

/** 决策类别 —— 什么类型的决策 */
export type DecisionCategory =
  | 'daily_recommendation'    // 每日推荐
  | 'mastery_change'           // 掌握等级变化
  | 'difficulty_adjustment'    // 难度调整
  | 'session_action'           // 会话中行为切换
  | 'review_schedule'          // 复习排期
  | 'user_override'            // 用户手动选择
  | 'scaffold_change'          // 脚手架级别调整

/** 单条决策日志 */
export interface DecisionLogEntry {
  /** 唯一标识 */
  id: string
  /** 时间戳 */
  timestamp: string
  /** 关联用户 ID */
  userId?: string | null
  /** 关联会话 ID */
  sessionId?: string | null
  /** 决策来源 */
  source: DecisionSource
  /** 决策类别 */
  category: DecisionCategory
  /** 选择的动作 */
  action: LearningAction | string
  /** 决策理由 */
  reason: string
  /** 输入快照（可选，用于调试） */
  inputSnapshot?: Record<string, unknown> | null
  /** 备选动作列表 */
  alternatives?: string[]
  /** 关联的知识点 ID */
  knowledgeNodeId?: string | null
  /** 关联的错误记录 ID */
  errorRecordId?: string | null
  /** 元数据 */
  metadata?: Record<string, unknown> | null
}

// ============================================================
// 日志构建器
// ============================================================

let idCounter = 0

function generateId(): string {
  idCounter++
  const ts = Date.now().toString(36)
  const rand = Math.random().toString(36).slice(2, 8)
  const seq = idCounter.toString(36)
  return `dlog_${ts}_${rand}_${seq}`
}

/** 创建日志条目的参数 */
export interface CreateLogParams {
  userId?: string | null
  sessionId?: string | null
  source: DecisionSource
  category: DecisionCategory
  action: LearningAction | string
  reason: string
  inputSnapshot?: Record<string, unknown> | null
  alternatives?: string[]
  knowledgeNodeId?: string | null
  errorRecordId?: string | null
  metadata?: Record<string, unknown> | null
}

/**
 * 创建一条决策日志条目（纯工厂函数，无副作用）。
 */
export function createDecisionLog(params: CreateLogParams): DecisionLogEntry {
  return {
    id: generateId(),
    timestamp: new Date().toISOString(),
    userId: params.userId ?? null,
    sessionId: params.sessionId ?? null,
    source: params.source,
    category: params.category,
    action: params.action,
    reason: params.reason,
    inputSnapshot: params.inputSnapshot ?? null,
    alternatives: params.alternatives ?? [],
    knowledgeNodeId: params.knowledgeNodeId ?? null,
    errorRecordId: params.errorRecordId ?? null,
    metadata: params.metadata ?? null,
  }
}

// ============================================================
// 便捷日志方法
// ============================================================

/**
 * 记录引擎做出的每日推荐决策。
 */
export function logDailyRecommendation(params: {
  userId?: string | null
  recommendation: Recommendation
  alternatives: Recommendation[]
  input: RecommendationInput
}): DecisionLogEntry {
  return createDecisionLog({
    userId: params.userId,
    source: 'engine',
    category: 'daily_recommendation',
    action: params.recommendation.action,
    reason: params.recommendation.reason,
    alternatives: params.alternatives.map(r => r.action),
    inputSnapshot: {
      isNewUser: params.input.isNewUser,
      pendingReviewCount: params.input.dueReviews.filter(r => r.isDue).length,
      weakPointCount: params.input.weakPoints.filter(w => w.masteryLevel < 2).length,
      totalCompletedSessions: params.input.totalCompletedSessions,
      hoursSinceLastSession: params.input.hoursSinceLastSession,
    },
    metadata: {
      recommendationTitle: params.recommendation.title,
      recommendationDescription: params.recommendation.description,
    },
  })
}

/**
 * 记录掌握等级变化。
 */
export function logMasteryChange(params: {
  userId?: string | null
  sessionId?: string | null
  knowledgeNodeId?: string | null
  errorRecordId?: string | null
  oldLevel: MasteryLevel
  newLevel: MasteryLevel
  reason: string
}): DecisionLogEntry {
  const actionLabel = params.newLevel > params.oldLevel ? 'MASTERY_UPGRADE' : 'MASTERY_DOWNGRADE'
  return createDecisionLog({
    userId: params.userId,
    sessionId: params.sessionId,
    source: 'engine',
    category: 'mastery_change',
    action: actionLabel,
    reason: params.reason,
    knowledgeNodeId: params.knowledgeNodeId,
    errorRecordId: params.errorRecordId,
    inputSnapshot: {
      oldLevel: params.oldLevel,
      newLevel: params.newLevel,
    },
  })
}

/**
 * 记录用户手动选择了与推荐不同的动作。
 */
export function logUserOverride(params: {
  userId?: string | null
  recommendedAction: LearningAction
  chosenAction: LearningAction
  reason?: string | null
}): DecisionLogEntry {
  return createDecisionLog({
    userId: params.userId,
    source: 'user',
    category: 'user_override',
    action: params.chosenAction,
    reason: params.reason ?? '用户手动选择',
    inputSnapshot: {
      recommendedAction: params.recommendedAction,
    },
  })
}

/**
 * 记录 LLM 建议的动作（仅当 LLM 建议与引擎不一致时）。
 */
export function logLlmSuggestion(params: {
  userId?: string | null
  sessionId?: string | null
  engineAction: LearningAction
  llmSuggestedAction: string
  accepted: boolean
  reason: string
}): DecisionLogEntry {
  return createDecisionLog({
    userId: params.userId,
    sessionId: params.sessionId,
    source: 'llm',
    category: 'session_action',
    action: params.accepted ? params.llmSuggestedAction : params.engineAction,
    reason: params.reason,
    inputSnapshot: {
      engineAction: params.engineAction,
      llmSuggestedAction: params.llmSuggestedAction,
      accepted: params.accepted,
    },
  })
}

/**
 * 记录难度调整。
 */
export function logDifficultyAdjustment(params: {
  userId?: string | null
  sessionId?: string | null
  direction: 'raise' | 'lower'
  reason: string
  context?: Record<string, unknown> | null
}): DecisionLogEntry {
  return createDecisionLog({
    userId: params.userId,
    sessionId: params.sessionId,
    source: 'engine',
    category: 'difficulty_adjustment',
    action: params.direction === 'raise' ? 'RAISE_DIFFICULTY' : 'LOWER_DIFFICULTY',
    reason: params.reason,
    metadata: params.context,
  })
}

// ============================================================
// 日志聚合器（内存缓冲，供客户端/服务端使用）
// ============================================================

/**
 * 内存中的日志聚合器。
 *
 * 使用方式：
 * - 在会话开始时创建 aggregator
 * - 每次决策后调用 aggregator.append(entry)
 * - 会话结束时调用 aggregator.flush() 获取所有日志并持久化
 */
export class DecisionLogAggregator {
  private entries: DecisionLogEntry[] = []

  /** 添加一条日志 */
  append(entry: DecisionLogEntry): void {
    this.entries.push(entry)
  }

  /** 批量添加 */
  appendAll(entries: DecisionLogEntry[]): void {
    this.entries.push(...entries)
  }

  /** 获取所有日志（只读） */
  getAll(): readonly DecisionLogEntry[] {
    return this.entries
  }

  /** 按类别过滤 */
  filterByCategory(category: DecisionCategory): DecisionLogEntry[] {
    return this.entries.filter(e => e.category === category)
  }

  /** 获取最近 N 条 */
  getRecent(n: number): DecisionLogEntry[] {
    return this.entries.slice(-n)
  }

  /** 清空并返回所有日志（用于持久化后重置） */
  flush(): DecisionLogEntry[] {
    const all = [...this.entries]
    this.entries = []
    return all
  }

  /** 日志数量 */
  get count(): number {
    return this.entries.length
  }

  /** 生成摘要 */
  summarize(): string {
    const byCategory = new Map<DecisionCategory, number>()
    const byAction = new Map<string, number>()

    for (const entry of this.entries) {
      byCategory.set(entry.category, (byCategory.get(entry.category) ?? 0) + 1)
      byAction.set(entry.action, (byAction.get(entry.action) ?? 0) + 1)
    }

    const parts: string[] = []
    byCategory.forEach((count, cat) => {
      parts.push(`${cat}: ${count}`)
    })
    return `共 ${this.entries.length} 条决策日志。` + parts.join('；')
  }
}

/**
 * 默认日志聚合器实例（跨会话存活）。
 * 上层组件/API 可以创建自己的实例。
 */
export const defaultLogAggregator = new DecisionLogAggregator()
