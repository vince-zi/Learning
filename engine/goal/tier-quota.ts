// ============================================================
// Engine Layer: Tier Quota — 配额分档器
// 需求1：目标由知识量正推。分桶判定，不用连乘公式。
//
// 判定优先级（从上到下，命中即止，不继续往下算）：
//   1. 情绪 = frustrated/anxious → 一票否决，直接最低档
//   2. 否则按 CEFR 带 × 近7日完成率 查矩阵落档
//
// 档位 → 每日练习单元数：最低 1 / 低 2 / 中 3 / 高 4
//   4 是封顶值 — 状态再好也不加码（目标必须低到拖垮不了执行力）
//
// 周期规划器：档位 × 该 CEFR 带节点平均单元数 → 预计天数
//   仅用于展示进度感，不可用来倒推压缩每日目标
// ============================================================

import type { CefrLevel, EmotionalState } from '../../core/models/learner'
import type { GoalTier } from '../../core/models/goal'

export type QuotaTier = GoalTier
export type CefrBand = 'low' | 'mid' | 'high'

export const TIER_QUOTA_CONFIG = {
  // 档位 → 每日练习单元数（4 封顶）
  unitsByTier: { lowest: 1, low: 2, medium: 3, high: 4 } as Record<QuotaTier, number>,
  // 1 个练习单元 ≈ 13 分钟（一次完整对话会话）
  minutesPerUnit: 13,
  // 情绪一票否决状态
  emotionVeto: ['frustrated', 'anxious'] as EmotionalState[],
  // 完成率阈值
  completionRateHigh: 0.85,
  completionRateMid: 0.5,
  // CEFR 带 → 每节点平均单元数（预计天数展示用）
  unitsPerNodeByCefrBand: { low: 4, mid: 6, high: 8 } as Record<CefrBand, number>,
} as const

/** CEFR 等级 → 带宽（A1-A2 / B1-B2 / C1-C2） */
export function cefrBand(level: CefrLevel): CefrBand {
  if (level === 'A1' || level === 'A2') return 'low'
  if (level === 'B1' || level === 'B2') return 'mid'
  return 'high'
}

/**
 * 分桶判定：情绪一票否决 > CEFR带 × 完成率矩阵。
 *
 * | 完成率 \ CEFR | A1-A2 | B1-B2 | C1-C2 |
 * | ≥85%         | 中档  | 中档  | 高档  |
 * | 50%-85%      | 低档  | 中档  | 中档  |
 * | <50%         | 最低档| 低档  | 低档  |
 */
export function decideQuotaTier(input: {
  cefrLevel: CefrLevel
  recentCompletionRate: number
  emotionalState: EmotionalState
}): QuotaTier {
  // 1. 情绪一票否决 — 不看 CEFR，不看完成率
  if (TIER_QUOTA_CONFIG.emotionVeto.includes(input.emotionalState)) {
    return 'lowest'
  }

  const band = cefrBand(input.cefrLevel)
  const rate = input.recentCompletionRate

  // 2. 矩阵判定
  if (rate >= TIER_QUOTA_CONFIG.completionRateHigh) {
    return band === 'high' ? 'high' : 'medium'
  }
  if (rate >= TIER_QUOTA_CONFIG.completionRateMid) {
    return band === 'low' ? 'low' : 'medium'
  }
  return band === 'low' ? 'lowest' : 'low'
}

/** 档位 → 每日单元数 */
export function dailyUnitsForTier(tier: QuotaTier): number {
  return TIER_QUOTA_CONFIG.unitsByTier[tier]
}

/** 档位 → 每日分钟数（单元数 × 13 分钟） */
export function dailyMinutesForTier(tier: QuotaTier): number {
  return dailyUnitsForTier(tier) * TIER_QUOTA_CONFIG.minutesPerUnit
}

/**
 * 周期规划器：预计多少天推进到下一个节点。
 * 只用于展示"进度感"，禁止反推压缩每日目标。
 */
export function expectedDaysToNextNode(tier: QuotaTier, cefrLevel: CefrLevel): number {
  const band = cefrBand(cefrLevel)
  const unitsPerNode = TIER_QUOTA_CONFIG.unitsPerNodeByCefrBand[band]
  const daily = dailyUnitsForTier(tier)
  return Math.ceil(unitsPerNode / daily)
}
