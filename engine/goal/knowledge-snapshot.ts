// ============================================================
// Engine Layer: Knowledge Snapshot
// 知识快照 — LLM/诊断感知的数字化落点，目标建立的唯一输入
//
// LLM 只负责"把语言变成数字"（CEFR/质量分/错误），
// 数字落地后的所有运算归本地确定性函数。
// ============================================================

import type { CefrLevel, EmotionalState, EnglishDiagnosisResult, EnglishLearnerProfile } from '../../core/models/learner'
import type { GoalSessionRecord, KnowledgeSnapshot } from '../../core/models/goal'
import { daysAgo } from './date-utils'

/** 近 N 天加权完成率：天数越近权重越高（指数衰减） */
export function computeWeightedCompletionRate(
  records: Pick<GoalSessionRecord, 'createdAt' | 'completed'>[],
  now: Date,
  windowDays: number = 7
): number {
  const recent = records.filter(r => daysAgo(recordDate(r.createdAt), now) < windowDays)
  if (recent.length === 0) return 0.7 // 无历史 → 中性偏保守值，不惩罚新用户

  let weightedSum = 0
  let weightTotal = 0
  for (const r of recent) {
    const age = daysAgo(recordDate(r.createdAt), now)
    const weight = Math.pow(0.5, age) // 指数衰减：今天 1.0，昨天 0.5，前天 0.25
    weightedSum += (r.completed ? 1 : 0) * weight
    weightTotal += weight
  }
  return Math.round((weightedSum / weightTotal) * 100) / 100
}

/** 近 N 天平均会话时长（分钟） */
export function computeAvgSessionMinutes(records: GoalSessionRecord[]): number {
  if (records.length === 0) return 0
  const total = records.reduce((sum, r) => sum + (r.actualMinutes || 0), 0)
  return Math.round(total / records.length)
}

/**
 * 汇总知识快照。
 * 优先级：最新诊断 > 档案兜底 > 中性默认值（不惩罚新用户）。
 */
export function buildKnowledgeSnapshot(input: {
  profile?: Partial<EnglishLearnerProfile>
  latestDiagnosis?: EnglishDiagnosisResult
  masteryByNode: Record<string, number>
  records: GoalSessionRecord[]
  now: Date
}): KnowledgeSnapshot {
  const { profile, latestDiagnosis, masteryByNode, records, now } = input

  const cefrLevel: CefrLevel =
    latestDiagnosis?.cefrEstimate ||
    profile?.cefrLevel ||
    'A1'

  const emotionalState: EmotionalState =
    latestDiagnosis?.emotionalState ||
    records[records.length - 1]?.emotionalState ||
    'confident'

  const recentRecords = records.filter(r => daysAgo(recordDate(r.createdAt), now) < 7)

  return {
    cefrLevel,
    knownVocabularySize: profile?.knownVocabularySize ?? 0,
    masteryByNode: masteryByNode ?? {},
    errorTypes: Array.from(
      new Set(records.slice(-10).flatMap(r => r.errorTypes))
    ),
    recentCompletionRate: computeWeightedCompletionRate(recentRecords, now),
    avgSessionMinutes: computeAvgSessionMinutes(records),
    emotionalState,
  }
}

/** ISO 时间 → YYYY-MM-DD */
export function recordDate(createdAt: string): string {
  return createdAt.slice(0, 10)
}

/** 最近一次记录日期（用于连续性判断），无则返回 null */
export function lastRecordDate(records: GoalSessionRecord[]): string | null {
  if (records.length === 0) return null
  return recordDate(records[records.length - 1].createdAt)
}
