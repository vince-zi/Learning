// ============================================================
// Review Scheduler Tests — 间隔重复 1/3/7/14
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  initialReview,
  advanceReview,
  dueReviews,
  nextInterval,
  REVIEW_INTERVALS,
} from '@/engine/goal/review-scheduler'
import { addDays } from '@/engine/goal/date-utils'

const NOW = new Date(2026, 7, 1, 10, 0, 0) // 2026-08-01 10:00

describe('initialReview', () => {
  it('新掌握节点 1 天后到期', () => {
    const item = initialReview('u1', 'self-intro', NOW)
    expect(item.intervalDays).toBe(1)
    expect(item.repetitions).toBe(0)
    expect(new Date(item.dueAt).getDate()).toBe(2)
  })
})

describe('nextInterval', () => {
  it('间隔翻倍：1→3→7→14→14 封顶', () => {
    expect(nextInterval(1)).toBe(3)
    expect(nextInterval(3)).toBe(7)
    expect(nextInterval(7)).toBe(14)
    expect(nextInterval(14)).toBe(14)
  })
  it('非法间隔回退到 14 封顶', () => {
    expect(nextInterval(5)).toBe(14)
  })
})

describe('advanceReview', () => {
  it('复习通过：间隔翻倍，重复次数 +1', () => {
    let item = initialReview('u1', 'self-intro', NOW)
    item = advanceReview(item, true, NOW)
    expect(item.intervalDays).toBe(3)
    expect(item.repetitions).toBe(1)
    expect(new Date(item.dueAt).getDate()).toBe(4)

    item = advanceReview(item, true, NOW)
    expect(item.intervalDays).toBe(7)

    item = advanceReview(item, true, NOW)
    expect(item.intervalDays).toBe(14)

    item = advanceReview(item, true, NOW)
    expect(item.intervalDays).toBe(14) // 封顶
    expect(item.repetitions).toBe(4)
  })
  it('复习未通过：间隔重置为 1 天，不惩罚但重来', () => {
    let item = initialReview('u1', 'self-intro', NOW)
    item = advanceReview(item, true, NOW)  // 1→3
    item = advanceReview(item, false, NOW) // 3→1
    expect(item.intervalDays).toBe(1)
    expect(item.repetitions).toBe(1)
    expect(new Date(item.dueAt).getDate()).toBe(2)
  })
  it('记录 lastReviewedAt', () => {
    const item = advanceReview(initialReview('u1', 'self-intro', NOW), true, NOW)
    expect(item.lastReviewedAt).toBe(NOW.toISOString())
  })
})

describe('dueReviews', () => {
  it('只返回到期项，按到期时间升序', () => {
    const items = [
      { ...initialReview('u1', 'a', NOW), dueAt: addDays(NOW, 2).toISOString() },
      { ...initialReview('u1', 'b', NOW), dueAt: addDays(NOW, -1).toISOString() },
      { ...initialReview('u1', 'c', NOW), dueAt: addDays(NOW, 0).toISOString() },
    ]
    const due = dueReviews(items, NOW)
    expect(due.map(i => i.nodeId)).toEqual(['b', 'c'])
  })
  it('无到期项 → 空数组', () => {
    const items = [{ ...initialReview('u1', 'a', NOW), dueAt: addDays(NOW, 1).toISOString() }]
    expect(dueReviews(items, NOW)).toEqual([])
  })
  it('间隔常量正确', () => {
    expect(REVIEW_INTERVALS).toEqual([1, 3, 7, 14])
  })
})
