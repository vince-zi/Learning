// ============================================================
// Engine Layer: Review Scheduler
// 间隔重复调度 — 1 天 → 3 天 → 7 天 → 14 天
//
// 遗忘曲线驱动：新学后 1/3/7/14 天各复习一次，通过则翻倍间隔，未达标准重置为 1 天
// ============================================================

import type { ReviewScheduleItem } from '../../core/models/goal'
import { addDays } from './date-utils'

export const REVIEW_INTERVALS = [1, 3, 7, 14] as const

/** 新学内容首次进入复习队列：1 天后 */
export function initialReview(userId: string, nodeId: string, now: Date): ReviewScheduleItem {
  return {
    userId,
    nodeId,
    dueAt: addDays(now, REVIEW_INTERVALS[0]).toISOString(),
    intervalDays: REVIEW_INTERVALS[0],
    repetitions: 0,
  }
}

/** 下一个间隔（1→3→7→14，14 封顶） */
export function nextInterval(current: number): number {
  const idx = REVIEW_INTERVALS.indexOf(current as (typeof REVIEW_INTERVALS)[number])
  if (idx < 0 || idx >= REVIEW_INTERVALS.length - 1) return REVIEW_INTERVALS[REVIEW_INTERVALS.length - 1]
  return REVIEW_INTERVALS[idx + 1]
}

/**
 * 复习完成后的调度推进。
 * - passed=true：间隔翻倍（1→3→7→14），重复次数 +1
 * - passed=false：间隔重置为 1 天（不惩罚，只是再给一次）
 */
export function advanceReview(item: ReviewScheduleItem, passed: boolean, now: Date): ReviewScheduleItem {
  const interval = passed ? nextInterval(item.intervalDays) : REVIEW_INTERVALS[0]
  return {
    ...item,
    dueAt: addDays(now, interval).toISOString(),
    intervalDays: interval,
    repetitions: passed ? item.repetitions + 1 : item.repetitions,
    lastReviewedAt: now.toISOString(),
  }
}

/** 到期复习项（dueAt ≤ now，按到期时间升序） */
export function dueReviews(items: ReviewScheduleItem[], now: Date): ReviewScheduleItem[] {
  const nowIso = now.toISOString()
  return items
    .filter(item => item.dueAt <= nowIso)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
}
