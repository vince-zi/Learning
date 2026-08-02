// ============================================================
// Server Service: Goal System
// 目标系统的服务层 — 目标周期 / 今日承诺 / 完成记录
//
// 本地确定性核心 + Supabase 持久化。
// 质量验收复用 engine/diagnosis 的本地诊断（英语错误分类器）。
// ============================================================

import type { EnglishLearnerProfile } from '@/core/models/learner'
import type { Message } from '@/core/models/session'
import type {
  CalibrationState,
  DailyCommitment,
  GoalPeriod,
  GoalSessionRecord,
  KnowledgeSnapshot,
  NodeMastery,
  ReviewScheduleItem,
} from '@/core/models/goal'
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph'
import { getZPDCandidates } from '@/core/knowledge-graph/graph-queries'
import { diagnoseEnglishResponse } from '@/engine/diagnosis/english-error-classifier'
import { buildKnowledgeSnapshot } from '@/engine/goal/knowledge-snapshot'
import { planGoalPeriod } from '@/engine/goal/goal-planner'
import { buildDailyCommitment } from '@/engine/goal/commitment-builder'
import { dueReviews, initialReview } from '@/engine/goal/review-scheduler'
import { computeMasteryDelta, applyMastery, isNodeCompleted } from '@/engine/goal/mastery'
import { scoreStructural, qualityScoreFromDiagnosis, countEnglishSentences } from '@/engine/goal/structural-scorer'
import { calibrate } from '@/engine/goal/calibrator'
import { decideQuotaTier } from '@/engine/goal/tier-quota'
import { isFulfilled, shouldDowngradeByRate, shouldDowngradeByEmotion, downgradeTier } from '@/engine/goal/fulfillment'
import { toDateStr } from '@/engine/goal/date-utils'

export interface GoalContext {
  userId: string
  profile: Partial<EnglishLearnerProfile> | null
  masteryRows: NodeMastery[]
  records: GoalSessionRecord[]
  calibration: CalibrationState | null
  today: string
  now: Date
}

/** 掌握度 ≥ 0.8 的节点 = 已完成 */
export function completedNodeIds(masteryRows: NodeMastery[]): string[] {
  return masteryRows.filter(m => isNodeCompleted(m.mastery)).map(m => m.nodeId)
}

/** 从 DB 行映射为引擎类型 */
function mapMasteryRows(rows: any[]): NodeMastery[] {
  return (rows || []).map((r: any) => ({
    userId: r.user_id,
    nodeId: r.node_id,
    mastery: r.mastery ?? 0,
    reviewsCompleted: r.reviews_completed ?? 0,
    status: r.status ?? 'next',
    updatedAt: r.updated_at ?? new Date().toISOString(),
  }))
}

function mapRecords(rows: any[]): GoalSessionRecord[] {
  return (rows || []).map((r: any) => ({
    id: r.id,
    userId: r.user_id,
    goalPeriodId: r.goal_period_id,
    commitmentId: r.commitment_id,
    sessionId: r.session_id,
    recordType: r.record_type,
    nodeId: r.node_id,
    plannedMinutes: r.planned_minutes ?? 0,
    actualMinutes: r.actual_minutes ?? 0,
    completed: r.completed ?? false,
    structuralScore: r.structural_score ?? 0,
    qualityScore: r.quality_score ?? 0,
    masteryDelta: r.mastery_delta ?? 0,
    sentencesProduced: r.sentences_produced ?? 0,
    errorTypes: r.error_types ?? [],
    emotionalState: r.emotional_state ?? 'confident',
    createdAt: r.created_at ?? new Date().toISOString(),
  }))
}

function mapCommitment(row: any): DailyCommitment {
  return {
    id: row.id,
    userId: row.user_id,
    goalPeriodId: row.goal_period_id,
    date: row.date,
    quotaMinutes: row.quota_minutes,
    status: row.status,
    adjustReason: row.adjust_reason ?? 'none',
    tasks: row.tasks ?? [],
    completedAt: row.completed_at,
    createdAt: row.created_at,
  }
}

function mapPeriod(row: any): GoalPeriod {
  return {
    id: row.id,
    userId: row.user_id,
    horizonDays: row.horizon_days,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    knowledgeGoals: row.knowledge_goals ?? [],
    outputGoals: row.output_goals ?? { targetSentences: 0 },
    reviewGoals: row.review_goals ?? { targetReviews: 0 },
    dailyQuota: row.daily_quota ?? {},
    estimatedDaysToNextNode: row.estimated_days_to_next_node ?? undefined,
    createdAt: row.created_at,
    completedAt: row.completed_at,
  }
}

/** 加载目标系统上下文（档案 / 掌握度 / 记录 / 校准） */
export async function loadGoalContext(supabase: any, userId: string): Promise<GoalContext> {
  const now = new Date()
  const today = toDateStr(now)

  const [{ data: profile }, { data: masteryRows }, { data: records }, { data: calibration }] =
    await Promise.all([
      supabase.from('english_learner_profiles').select('*').eq('user_id', userId).maybeSingle(),
      supabase.from('node_mastery').select('*').eq('user_id', userId),
      supabase.from('goal_session_records').select('*').eq('user_id', userId).order('created_at', { ascending: true }),
      supabase.from('calibration_state').select('*').eq('user_id', userId).maybeSingle(),
    ])

  return {
    userId,
    profile: profile ?? null,
    masteryRows: mapMasteryRows(masteryRows),
    records: mapRecords(records),
    calibration: calibration ? { ...calibration, updatedAt: calibration.updated_at } : null,
    today,
    now,
  }
}

/** 汇总知识快照（无诊断时用档案兜底） */
export function buildSnapshot(ctx: GoalContext): KnowledgeSnapshot {
  return buildKnowledgeSnapshot({
    profile: ctx.profile ?? undefined,
    masteryByNode: Object.fromEntries(ctx.masteryRows.map(m => [m.nodeId, m.mastery])),
    records: ctx.records,
    now: ctx.now,
  })
}

/** 查找或建立当前活跃目标周期（过期自动完成 + 校准 + 续期） */
export async function getOrCreateActivePeriod(supabase: any, ctx: GoalContext): Promise<{ period: GoalPeriod; created: boolean }> {
  const { data: activeRows } = await supabase
    .from('goal_periods')
    .select('*')
    .eq('user_id', ctx.userId)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(1)

  const active = activeRows?.[0]

  if (active && active.end_date >= ctx.today) {
    // 顺手把过期未完成的承诺标记为 missed
    await markStaleCommitments(supabase, ctx.userId, active.id, ctx.today)
    return { period: mapPeriod(active), created: false }
  }

  if (active) {
    // 周期到期：完成 + 校准
    await supabase
      .from('goal_periods')
      .update({ status: 'completed', completed_at: ctx.now.toISOString() })
      .eq('id', active.id)
    await persistCalibration(supabase, ctx, mapPeriod(active))
  }

  // 建立新周期
  return { period: await createPeriod(supabase, ctx), created: true }
}

/** 建立新周期（放弃现有活跃周期；含无声降档判定） */
export async function createPeriod(supabase: any, ctx: GoalContext, horizonDays?: number): Promise<GoalPeriod> {
  // 放弃未完成的活跃周期
  await supabase
    .from('goal_periods')
    .update({ status: 'abandoned', completed_at: ctx.now.toISOString() })
    .eq('user_id', ctx.userId)
    .eq('status', 'active')

  const snapshot = buildSnapshot(ctx)

  // 需求2 降档：连续 3 天完成率 <50%（需 ≥3 天数据）或 单日情绪 frustrated → 降一档
  // 无声、无惩罚：用户只会感觉"目标变少了"
  const last3 = ctx.records.slice(-3)
  const completedCountLast3 = last3.filter(r => r.completed).length
  const recentEmotion = ctx.records[ctx.records.length - 1]?.emotionalState
  const has3DaysData = ctx.records.length >= 3
  const baseTier = decideQuotaTier({
    cefrLevel: snapshot.cefrLevel,
    recentCompletionRate: snapshot.recentCompletionRate,
    emotionalState: snapshot.emotionalState,
  })
  const shouldDowngrade = (has3DaysData && shouldDowngradeByRate(completedCountLast3)) || shouldDowngradeByEmotion(recentEmotion)
  const tierOverride = shouldDowngrade ? downgradeTier(baseTier) : undefined
  if (tierOverride) {
    console.log('[GoalService] silent tier downgrade:', baseTier, '→', tierOverride)
  }

  const period = planGoalPeriod({
    userId: ctx.userId,
    snapshot,
    completedNodeIds: completedNodeIds(ctx.masteryRows),
    graph: englishKnowledgeGraph,
    horizonDays,
    tierOverride,
    now: ctx.now,
  })

  const { data, error } = await supabase
    .from('goal_periods')
    .insert({
      id: period.id,
      user_id: period.userId,
      horizon_days: period.horizonDays,
      start_date: period.startDate,
      end_date: period.endDate,
      status: 'active',
      knowledge_goals: period.knowledgeGoals,
      output_goals: period.outputGoals,
      review_goals: period.reviewGoals,
      daily_quota: period.dailyQuota,
      estimated_days_to_next_node: period.estimatedDaysToNextNode ?? null,
    })
    .select()
    .single()

  if (error) {
    // insert 失败（如外键约束）时返回引擎对象本身（已是目标形状，且幂等可重试）
    console.error('[GoalService] createPeriod insert failed:', error.message)
    return period
  }

  return mapPeriod(data)
}

/** 把周期内已过期但未完成的承诺标记为 missed */
async function markStaleCommitments(supabase: any, userId: string, periodId: string, today: string) {
  await supabase
    .from('daily_commitments')
    .update({ status: 'missed' })
    .eq('user_id', userId)
    .eq('goal_period_id', periodId)
    .eq('status', 'pending')
    .lt('date', today)
}

/** 周期完成时的校准持久化（速率系数 + 降档/升档 + 周末系数） */
async function persistCalibration(supabase: any, ctx: GoalContext, period: GoalPeriod) {
  const periodRecords = ctx.records.filter(r => r.goalPeriodId === period.id)
  const targetNodeIds = period.knowledgeGoals.map(g => g.nodeId)
  const completedInPeriod = ctx.masteryRows.filter(m => targetNodeIds.includes(m.nodeId) && isNodeCompleted(m.mastery)).length

  const state = calibrate({
    userId: ctx.userId,
    cefrLevel: ctx.profile?.cefrLevel ?? 'A1',
    records: periodRecords,
    completedInPeriod,
    expectedNodes: period.knowledgeGoals.length,
    now: ctx.now,
  })

  await supabase.from('calibration_state').upsert({
    user_id: ctx.userId,
    cefr_level: state.cefrLevel,
    speed_factor: state.speedFactor,
    quota_multiplier: 1,   // 弃用：降档已改为档位级（tier），保留字段兼容
    recent_completion_rate: state.recentCompletionRate,
    avg_session_minutes: state.avgSessionMinutes,
    weekend_factor: state.weekendFactor,
    updated_at: ctx.now.toISOString(),
  })
}

/** 查找或建立今日承诺 */
export async function getOrCreateTodayCommitment(supabase: any, ctx: GoalContext, period: GoalPeriod): Promise<DailyCommitment> {
  const { data: existing } = await supabase
    .from('daily_commitments')
    .select('*')
    .eq('user_id', ctx.userId)
    .eq('date', ctx.today)
    .maybeSingle()

  if (existing) return mapCommitment(existing)

  const { data: reviewRows } = await supabase
    .from('review_queue')
    .select('*')
    .eq('user_id', ctx.userId)
    .lte('due_at', ctx.now.toISOString())

  const queue: ReviewScheduleItem[] = (reviewRows || []).map((r: any) => ({
    userId: r.user_id,
    nodeId: r.node_id,
    dueAt: r.due_at,
    intervalDays: r.interval_days,
    repetitions: r.repetitions,
    lastReviewedAt: r.last_reviewed_at,
  }))

  const commitment = buildDailyCommitment({
    period,
    dueReviews: dueReviews(queue, ctx.now),
    graph: englishKnowledgeGraph,
    zpdCandidates: getZPDCandidates(completedNodeIds(ctx.masteryRows), englishKnowledgeGraph),
    now: ctx.now,
  })

  const { data, error } = await supabase
    .from('daily_commitments')
    .insert({
      id: commitment.id,
      user_id: commitment.userId,
      goal_period_id: commitment.goalPeriodId,
      date: commitment.date,
      quota_minutes: commitment.quotaMinutes,
      status: 'pending',
      adjust_reason: 'none',
      tasks: commitment.tasks,
    })
    .select()
    .single()

  if (data) return mapCommitment(data)
  if (error) console.error('[GoalService] commitment insert failed:', error.message)

  // 并发冲突：重新查询（唯一索引 user_id + date 保证不重复）
  const { data: retry } = await supabase
    .from('daily_commitments')
    .select('*')
    .eq('user_id', ctx.userId)
    .eq('date', ctx.today)
    .maybeSingle()
  if (!retry) throw new Error('[GoalService] Failed to create today commitment')
  return mapCommitment(retry)
}

/** 周期内各节点的掌握度汇总（含目标进度） */
export function periodMastery(ctx: GoalContext, period: GoalPeriod) {
  return period.knowledgeGoals.map(goal => {
    const mastery = ctx.masteryRows.find(m => m.nodeId === goal.nodeId)
    return {
      nodeId: goal.nodeId,
      mastery: mastery?.mastery ?? 0,
      targetMastery: goal.targetMastery,
      completed: isNodeCompleted(mastery?.mastery ?? 0, goal.targetMastery),
    }
  })
}

/**
 * 完成今日承诺（服务端重算验收，不信任客户端分数）
 *
 * 需求2 履约判定：当日完成的会话单元数 ≥ 档位要求 → 完成（不看质量）；
 * 验收（结构 × 0.3 + 质量 × 0.7 → 掌握度 → 复习队列）照常执行，质量轨道不受影响。
 */
export async function completeTodayCommitment(
  supabase: any,
  userId: string,
  body: { sessionId?: string; userText?: string; actualMinutes?: number; nodeId?: string }
): Promise<{
  commitment: DailyCommitment
  record: GoalSessionRecord | null
  mastery: number
  completedNode: boolean
  fulfilled: boolean
  unitsToday: number
  requiredUnits: number
}> {
  const ctx = await loadGoalContext(supabase, userId)
  const { period } = await getOrCreateActivePeriod(supabase, ctx)
  const commitment = await getOrCreateTodayCommitment(supabase, ctx, period)

  if (commitment.status === 'completed') {
    // 幂等：已完成的承诺直接返回
    const { data: existing } = await supabase
      .from('goal_session_records')
      .select('*')
      .eq('commitment_id', commitment.id)
      .order('created_at', { ascending: false })
      .limit(1)
    const rec = existing?.[0]
    return {
      commitment,
      record: rec ? mapRecords([rec])[0] : null,
      mastery: ctx.masteryRows.find(m => m.nodeId === rec?.node_id)?.mastery ?? 0,
      completedNode: false,
      fulfilled: true,
      unitsToday: period.dailyQuota?.units ?? 1,
      requiredUnits: period.dailyQuota?.units ?? 1,
    }
  }

  // 需求2 履约判定：当日完成的完整会话数（单元数）≥ 档位要求
  const todayStart = new Date(ctx.now.getFullYear(), ctx.now.getMonth(), ctx.now.getDate())
  const tomorrowStart = new Date(todayStart.getTime() + 86400000)
  const { count: sessionsToday } = await supabase
    .from('learning_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('status', 'completed')
    .gte('completed_at', todayStart.toISOString())
    .lt('completed_at', tomorrowStart.toISOString())
  const unitsToday = sessionsToday ?? 0
  const requiredUnits = period.dailyQuota?.units ?? 1
  const fulfilled = isFulfilled(unitsToday, requiredUnits)

  // 1. 收集用户产出文本：sessionId 会话 → 全部用户消息；否则用 body.userText
  let userText = body.userText ?? ''
  const history: Message[] = []
  if (body.sessionId) {
    const { data: messages } = await supabase
      .from('messages')
      .select('*')
      .eq('session_id', body.sessionId)
      .order('created_at', { ascending: true })
    for (const m of messages ?? []) {
      history.push({ id: m.id, sessionId: m.session_id, role: m.role, messageType: m.message_type, content: m.content, createdAt: m.created_at })
      if (m.role === 'user') userText += (userText ? ' ' : '') + m.content
    }
  }

  if (!userText.trim()) {
    throw new GoalValidationError('没有可验收的内容：请先完成一次对话，或提供 userText')
  }

  // 2. 双重验收（全本地、确定性）
  const diagnosis = diagnoseEnglishResponse(userText, history, ctx.profile ?? undefined)
  const nodeId = body.nodeId ?? commitment.tasks.find(t => t.type === 'new_questions')?.nodeId ?? commitment.tasks[0]?.nodeId ?? 'self-intro'
  const structural = scoreStructural(userText, nodeId)
  const quality = qualityScoreFromDiagnosis(diagnosis)
  const delta = computeMasteryDelta(structural, quality)

  // 3. 掌握度累积（0→1，非二元）
  const currentMastery = ctx.masteryRows.find(m => m.nodeId === nodeId)?.mastery ?? 0
  const nextMastery = applyMastery(currentMastery, delta)
  const nowCompleted = isNodeCompleted(nextMastery)
  const currentStatus = nowCompleted ? 'explored' : 'next'

  await supabase.from('node_mastery').upsert({
    user_id: userId,
    node_id: nodeId,
    mastery: nextMastery,
    status: currentStatus,
    updated_at: ctx.now.toISOString(),
  })

  // 4. 新掌握节点进入间隔重复队列（1 天后）
  if (nowCompleted) {
    await supabase.from('review_queue').insert({
      user_id: userId,
      node_id: nodeId,
      due_at: initialReview(userId, nodeId, ctx.now).dueAt,
      interval_days: 1,
      repetitions: 0,
    })
  }

  // 5. 会话记录（校准数据原料）
  const { data: recordRow } = await supabase
    .from('goal_session_records')
    .insert({
      user_id: userId,
      goal_period_id: commitment.goalPeriodId,
      commitment_id: commitment.id,
      session_id: body.sessionId ?? null,
      record_type: commitment.tasks.some(t => t.type === 'review') ? 'mixed' : 'new',
      node_id: nodeId,
      planned_minutes: commitment.quotaMinutes,
      actual_minutes: body.actualMinutes ?? commitment.quotaMinutes,
      completed: true,
      structural_score: structural,
      quality_score: quality,
      mastery_delta: delta,
      sentences_produced: countEnglishSentences(userText),
      error_types: diagnosis.errorsInResponse.map(e => e.errorType),
      emotional_state: diagnosis.emotionalState,
    })
    .select()
    .single()

  // 6. 履约完成（仅单元数达标才标记 completed — 不看质量）
  if (fulfilled) {
    await supabase
      .from('daily_commitments')
      .update({ status: 'completed', completed_at: ctx.now.toISOString() })
      .eq('id', commitment.id)
  }

  return {
    commitment: fulfilled
      ? { ...commitment, status: 'completed', completedAt: ctx.now.toISOString() }
      : commitment,
    record: mapRecords([recordRow])[0],
    mastery: nextMastery,
    completedNode: nowCompleted,
    fulfilled,
    unitsToday,
    requiredUnits,
  }
}

export class GoalValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GoalValidationError'
  }
}
