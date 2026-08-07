// ============================================================
// Engine Layer: Recommendation Engine (推荐引擎)
//
// 根据用户学习数据生成"今天学什么"的结构化推荐。
// 纯规则驱动，每一类推荐都有可解释的决策理由。
//
// 输入：用户学习画像（启动数据 + 历史记录）
// 输出：带理由和优先级的推荐列表
//
// 与 LLM 的关系：
// - 引擎产出一个优先推荐 + 备选列表
// - LLM 可以在允许的 LearningAction 范围内建议调整
// - 最终由代码层 + 用户选择确定
// ============================================================

import type { LearningAction } from './learning-actions'
import { LEARNING_ACTION_DESCRIPTIONS } from './learning-actions'
import type { MasteryLevel } from './mastery-machine'
import { MASTERY_LEVEL_LABELS } from './mastery-machine'

// ============================================================
// 输入类型
// ============================================================

/** 薄弱点记录 */
export interface WeakPoint {
  id: string
  label: string               // e.g. "过去时态", "冠词 a/an/the"
  errorPattern: string        // 错误模式标识
  masteryLevel: MasteryLevel
  lastErrorAt: string         // ISO timestamp
  errorCount: number          // 累计错误次数
  reviewDue: boolean          // 是否到期需要复习
}

/** 待复习项 */
export interface ReviewItem {
  id: string
  label: string
  masteryLevel: MasteryLevel
  nextReviewAt: string | null // ISO timestamp
  isDue: boolean
  checkpoint: string          // review checkpoint label
}

/** 会话摘要 */
export interface RecentSessionSummary {
  sessionId: string
  theme: string | null
  startedAt: string
  completedAt?: string | null
  messageCount: number
  status: string              // 'in_progress' | 'completed' | 'dropped'
}

/** 推荐引擎输入 */
export interface RecommendationInput {
  /** 用户是否为新用户（从未有过会话） */
  isNewUser: boolean
  /** 是否有进行中的会话 */
  hasActiveSession: boolean
  /** 进行中的会话信息 */
  activeSession?: RecentSessionSummary | null
  /** 待复习的薄弱点列表 */
  weakPoints: WeakPoint[]
  /** 即将到期的复习项 */
  dueReviews: ReviewItem[]
  /** 最近的会话 */
  recentSessions: RecentSessionSummary[]
  /** 当前是否在目标周期内 */
  hasActiveGoal: boolean
  /** 总完成会话数 */
  totalCompletedSessions: number
  /** 最近一次会话距今多少小时（无记录时传 null） */
  hoursSinceLastSession: number | null
  /** 当前 CEFR 等级 */
  cefrLevel?: string | null
}

// ============================================================
// 输出类型
// ============================================================

/** 单条推荐 */
export interface Recommendation {
  /** 推荐的学习动作 */
  action: LearningAction
  /** 推荐优先级 (1 = 最高，数字越大优先级越低) */
  priority: number
  /** 人类可读的推荐标题 */
  title: string
  /** 详细描述 */
  description: string
  /** 决策理由（可解释） */
  reason: string
  /** 关联的薄弱点 ID 列表 */
  relatedWeakPointIds?: string[]
  /** 推荐进入的页面 */
  targetSection: 'practice' | 'review' | 'discovery'
}

/** 推荐引擎输出 */
export interface RecommendationOutput {
  /** 首要推荐（如果用户不选，就按这个来） */
  primary: Recommendation
  /** 备选推荐列表（按优先级排列，供用户选择） */
  alternatives: Recommendation[]
  /** 全局说明文字（用于首页展示） */
  summary: string
}

// ============================================================
// 推荐生成
// ============================================================

/**
 * 生成今日学习推荐。
 *
 * 决策优先级（从高到低）：
 * 1. 新用户 → 新手引导
 * 2. 有待复习项 → 复习优先
 * 3. 有进行中会话 → 继续
 * 4. 有待巩固薄弱点 → 刻意练习
 * 5. 长期未练习 → 可理解输入（温习）
 * 6. 正常节奏 → 继续当前或新话题
 * 7. 兜底 → 自由对话
 */
export function generateRecommendations(input: RecommendationInput): RecommendationOutput {
  const recs: Recommendation[] = []

  // ---- 优先级 1：新用户 ----
  if (input.isNewUser) {
    const primary = makeRecommendation('NEW_TOPIC', 1, {
      title: '开始你的第一次学习',
      description: '从自我介绍开始，让 AI 了解你的英语水平',
      reason: '新用户，进行初次水平摸底',
      targetSection: 'practice',
    })
    return makeOutput(primary, [primary], '准备开始你的英语学习之旅！')
  }

  // ---- 优先级 2：有到期的复习项 ----
  const urgentReviews = input.dueReviews.filter(r => r.isDue)
  if (urgentReviews.length > 0) {
    const labels = urgentReviews.map(r => r.label).slice(0, 3).join('、')
    const primary = makeRecommendation('REVIEW_WEAK_POINT', 1, {
      title: `${urgentReviews.length} 个知识点需要复习`,
      description: `包括：${labels}${urgentReviews.length > 3 ? '等' : ''}`,
      reason: `${urgentReviews.length} 个复习项已到期`,
      targetSection: 'review',
      relatedWeakPointIds: urgentReviews.map(r => r.id),
    })
    recs.push(primary)
  }

  // ---- 优先级 3：有进行中会话 ----
  if (input.hasActiveSession && input.activeSession) {
    const session = input.activeSession
    const primary = makeRecommendation('CONTINUE_CURRENT', urgentReviews.length > 0 ? 2 : 1, {
      title: '继续上次的练习',
      description: session.theme ? `主题：${session.theme}` : '继续未完成的会话',
      reason: `有未完成的会话（${session.messageCount} 条消息）`,
      targetSection: 'practice',
    })
    if (urgentReviews.length > 0) {
      recs.push(primary)
    } else {
      recs.unshift(primary)
    }
  }

  // ---- 优先级 4：有待巩固的薄弱点（非紧急但存在） ----
  const activeWeakPoints = input.weakPoints.filter(
    w => w.masteryLevel < 2 && w.errorCount >= 2
  )
  if (activeWeakPoints.length > 0) {
    const labels = activeWeakPoints.map(w => w.label).slice(0, 3).join('、')
    const primary = makeRecommendation('DELIBERATE_PRACTICE', 4, {
      title: `巩固 ${activeWeakPoints.length} 个薄弱点`,
      description: `针对性练习：${labels}${activeWeakPoints.length > 3 ? '等' : ''}`,
      reason: `检测到 ${activeWeakPoints.length} 个薄弱点（累计错误 ≥ 2 次，尚未掌握）`,
      targetSection: 'practice',
      relatedWeakPointIds: activeWeakPoints.map(w => w.id),
    })
    recs.push(primary)
  }

  // ---- 优先级 5：长期未练习（超过 48 小时） ----
  if (
    input.hoursSinceLastSession !== null &&
    input.hoursSinceLastSession > 48 &&
    input.totalCompletedSessions > 0
  ) {
    const days = Math.round(input.hoursSinceLastSession / 24)
    const primary = makeRecommendation('COMPREHENSIBLE_INPUT', 5, {
      title: `你已经 ${days} 天没练习了`,
      description: '先看一些轻松的内容，找回语感',
      reason: `距上次会话已过 ${days} 天，建议从可理解输入开始热身`,
      targetSection: 'practice',
    })
    recs.push(primary)
  }

  // ---- 优先级 6：正常节奏 ----
  if (input.totalCompletedSessions >= 5 && input.recentSessions.length > 0) {
    // 有一定积累 → 引导输出
    const lastTheme = input.recentSessions[0]?.theme
    const primary = makeRecommendation('GUIDED_OUTPUT', 6, {
      title: lastTheme ? `继续练习「${lastTheme}」` : '进入引导式输出',
      description: '尝试独立构造句子，AI 会在你需要时提供提示',
      reason: '学习节奏正常，进入引导式输出阶段',
      targetSection: 'practice',
    })
    recs.push(primary)
  } else if (input.totalCompletedSessions > 0) {
    // 刚开始 → 可理解输入
    const primary = makeRecommendation('COMPREHENSIBLE_INPUT', 6, {
      title: '继续积累语感',
      description: 'AI 会提供适合你水平的阅读或听力材料',
      reason: `已完成 ${input.totalCompletedSessions} 次会话，继续积累阶段`,
      targetSection: 'practice',
    })
    recs.push(primary)
  }

  // ---- 优先级 7：兜底 ----
  const fallback = makeRecommendation('FREE_CONVERSATION', 7, {
    title: '随便聊聊',
    description: '没有压力，想到什么聊什么',
    reason: '无紧急事项，自由对话维持语感',
    targetSection: 'practice',
  })
  recs.push(fallback)

  // 按优先级排序
  recs.sort((a, b) => a.priority - b.priority)

  const primary = recs[0]
  const alternatives = recs.filter(r => r.action !== primary.action)

  // 生成总结文字
  const summary = buildSummary(primary, input)

  return makeOutput(primary, alternatives, summary)
}

// ============================================================
// 辅助函数
// ============================================================

function makeRecommendation(
  action: LearningAction,
  priority: number,
  opts: {
    title: string
    description: string
    reason: string
    targetSection: Recommendation['targetSection']
    relatedWeakPointIds?: string[]
  },
): Recommendation {
  return {
    action,
    priority,
    title: opts.title,
    description: opts.description,
    reason: opts.reason,
    targetSection: opts.targetSection,
    relatedWeakPointIds: opts.relatedWeakPointIds,
  }
}

function makeOutput(
  primary: Recommendation,
  alternatives: Recommendation[],
  summary: string,
): RecommendationOutput {
  return { primary, alternatives, summary }
}

function buildSummary(primary: Recommendation, input: RecommendationInput): string {
  const parts: string[] = []

  if (input.isNewUser) {
    return '欢迎来到 Learniny！让我们先了解一下你的英语水平。'
  }

  const dueCount = input.dueReviews.filter(r => r.isDue).length
  if (dueCount > 0) {
    parts.push(`${dueCount} 个知识点等待复习`)
  }

  const weakCount = input.weakPoints.filter(w => w.masteryLevel < 2).length
  if (weakCount > 0) {
    parts.push(`${weakCount} 个薄弱点待巩固`)
  }

  if (input.hasActiveSession) {
    parts.push('有未完成的会话')
  }

  if (input.totalCompletedSessions > 0) {
    const levelLabel = input.cefrLevel ? ` (${input.cefrLevel})` : ''
    parts.push(`已完成 ${input.totalCompletedSessions} 次练习${levelLabel}`)
  }

  if (parts.length === 0) {
    return '今天想练点什么？'
  }

  return parts.join(' · ') + '。推荐：' + primary.title
}

// ============================================================
// 从原始数据构建输入（便捷方法）
// ============================================================

/**
 * 从 bootstrap 数据和本地状态构建 RecommendationInput。
 * 这个函数方便在客户端调用时组装数据。
 */
export function buildRecommendationInput(params: {
  isNewUser: boolean
  hasActiveSession: boolean
  activeSession?: RecentSessionSummary | null
  weakPoints?: WeakPoint[]
  dueReviews?: ReviewItem[]
  recentSessions?: RecentSessionSummary[]
  hasActiveGoal?: boolean
  totalCompletedSessions?: number
  hoursSinceLastSession?: number | null
  cefrLevel?: string | null
}): RecommendationInput {
  return {
    isNewUser: params.isNewUser,
    hasActiveSession: params.hasActiveSession,
    activeSession: params.activeSession ?? null,
    weakPoints: params.weakPoints ?? [],
    dueReviews: params.dueReviews ?? [],
    recentSessions: params.recentSessions ?? [],
    hasActiveGoal: params.hasActiveGoal ?? false,
    totalCompletedSessions: params.totalCompletedSessions ?? 0,
    hoursSinceLastSession: params.hoursSinceLastSession ?? null,
    cefrLevel: params.cefrLevel ?? null,
  }
}
