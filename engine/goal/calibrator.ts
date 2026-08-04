// ============================================================
// Engine Layer: Calibrator
// 周校准 — 系统自我修正，让"知识量 → 进度"的估算长眼睛
//
// 核心：speedFactor（实际速率 ÷ 预估速率）修正配额系数，
// weekendFactor 吸收"周末掉链子"的规律性偏差。
// ============================================================

import type { CefrLevel } from '../../core/models/learner'
import type { CalibrationState, GoalSessionRecord } from '../../core/models/goal'
import { computeWeightedCompletionRate, computeAvgSessionMinutes } from './knowledge-snapshot'
import { isWeekend, toDateStr } from './date-utils'

export const CALIBRATOR_CONFIG = {
  weekendRateRatio: 0.7,  // 周末完成率 < 工作日 × 0.7 → 周末系数 0.8
  weekendFactor: 0.8,
} as const

export interface CalibrateInput {
  userId: string
  cefrLevel: CefrLevel
  records: GoalSessionRecord[]          // 本周期全部会话记录
  completedInPeriod: number             // 周期内已完成的节点数
  expectedNodes: number                 // 周期目标节点数（0 时用 1 防除零）
  now: Date
}

/**
 * 计算校准状态。
 * speedFactor = 实际完成数 ÷ 目标数
 * 降档已改为档位级（fulfillment.downgradeTier），配额系数字段弃用（保留写 1 兼容表结构）。
 */
export function calibrate(input: CalibrateInput): CalibrationState {
  const { userId, cefrLevel, records, now } = input
  const expected = Math.max(1, input.expectedNodes)

  const speedFactor = Math.round((input.completedInPeriod / expected) * 100) / 100
  const quotaMultiplier = 1

  // 周末系数：周末完成率显著低于工作日 → 周末配额自动缩水
  const weekendRecords = records.filter(r => isWeekend(toDateStr(new Date(r.createdAt))))
  const weekdayRecords = records.filter(r => !isWeekend(toDateStr(new Date(r.createdAt))))
  let weekendFactor = 1
  if (weekendRecords.length >= 2 && weekdayRecords.length >= 2) {
    const weekendRate = weekendRecords.filter(r => r.completed).length / weekendRecords.length
    const weekdayRate = weekdayRecords.filter(r => r.completed).length / weekdayRecords.length
    if (weekdayRate > 0 && weekendRate < weekdayRate * CALIBRATOR_CONFIG.weekendRateRatio) {
      weekendFactor = CALIBRATOR_CONFIG.weekendFactor
    }
  }

  return {
    userId,
    cefrLevel,
    speedFactor,
    quotaMultiplier,
    recentCompletionRate: computeWeightedCompletionRate(records, now),
    avgSessionMinutes: computeAvgSessionMinutes(records),
    weekendFactor,
    updatedAt: now.toISOString(),
  }
}
