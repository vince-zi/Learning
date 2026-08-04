// ============================================================
// Engine Layer: Fulfillment — 履约判定 + 降档逻辑
// 需求2：完成标准保护执行力
//
// 履约判定：今天完成的单元数 ≥ 当日档位要求 → 完成
//   —— 只看"够不够量"，不看质量（质量归掌握度轨道）
// 降档逻辑：连续 3 天完成率 <50%，或单日情绪 frustrated
//   → 自动降一档（无声、无惩罚，用户只感觉目标变少）
// ============================================================

import type { EmotionalState } from '../../core/models/learner'
import type { GoalTier } from '../../core/models/goal'

export const FULFILLMENT_CONFIG = {
  lowRateWindowDays: 3,     // 统计近 3 天
  lowRateThreshold: 0.5,    // 完成率 <50% 触发
  frustratedStates: ['frustrated', 'anxious'] as EmotionalState[],
} as const

/**
 * 履约判定：单元数达标即完成。
 * 不看这些单元里的错误率、对话质量 — 质量由掌握度轨道负责。
 */
export function isFulfilled(completedUnits: number, requiredUnits: number): boolean {
  return completedUnits >= requiredUnits
}

/**
 * 降档判定 A：连续 3 天完成率 <50%。
 * 近 3 天里完成天数 ≤ 1（3 天完成 0-1 天 = 完成率 ≤33%）。
 * ⚠️ 调用方必须保证已有 ≥3 天的数据，新用户无历史不得因完成率降档。
 */
export function shouldDowngradeByRate(completedCountLast3Days: number): boolean {
  return completedCountLast3Days <= FULFILLMENT_CONFIG.lowRateWindowDays - 2
}

/**
 * 降档判定 B：单日情绪 frustrated/anxious。
 * 情绪降档不看数据量，单日即可触发。
 */
export function shouldDowngradeByEmotion(recentEmotionalState?: EmotionalState): boolean {
  return !!recentEmotionalState && FULFILLMENT_CONFIG.frustratedStates.includes(recentEmotionalState)
}

/** 档位降一档（最低档不再降，停在 lowest） */
export function downgradeTier(tier: GoalTier): GoalTier {
  switch (tier) {
    case 'high': return 'medium'
    case 'medium': return 'low'
    case 'low': return 'lowest'
    case 'lowest': return 'lowest'
  }
}
