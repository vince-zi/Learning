// ============================================================
// Next Action Tests — 决策优先级（需求3）
// committed_task > pending_review > pending_node
// ============================================================

import { describe, it, expect } from 'vitest'
import { decideNextAction } from '@/engine/goal/next-action'
import type { NextActionInput } from '@/engine/goal/next-action'

function input(overrides: Partial<NextActionInput> = {}): NextActionInput {
  return {
    committedTask: null,
    pendingReviewCount: 0,
    pendingNode: null,
    ...overrides,
  }
}

describe('decideNextAction — 优先级', () => {
  it('1. committed_task 永远优先（即使有错题和新节点）', () => {
    const action = decideNextAction(input({
      committedTask: { title: '自选话题：过去时', subtitle: '你自己选的' },
      pendingReviewCount: 5,
      pendingNode: { nodeId: 'daily-routine', label: '日常起居' },
    }))
    expect(action.title).toBe('自选话题：过去时')
    expect(action.cta).toBe('继续')
    expect(action.section).toBe('practice')
  })

  it('2. 无 committed_task 时看 pending_review（没聊顺的优先于新话题）', () => {
    const action = decideNextAction(input({
      pendingReviewCount: 3,
      pendingNode: { nodeId: 'daily-routine', label: '日常起居' },
    }))
    expect(action.section).toBe('review')
    expect(action.title).toBe('上次有几个地方没聊顺')
    expect(action.subtitle).toContain('3')
    expect(action.cta).toBe('去聊聊')
  })

  it('3. 都干净时看 pending_node → 新话题', () => {
    const action = decideNextAction(input({
      pendingNode: { nodeId: 'daily-routine', label: '日常起居' },
    }))
    expect(action.section).toBe('practice')
    expect(action.title).toBe('想聊聊新话题吗')
    expect(action.subtitle).toContain('日常起居')
    expect(action.cta).toBe('去聊聊')
  })

  it('兜底：全部为空 → 随便聊聊', () => {
    const action = decideNextAction(input())
    expect(action.section).toBe('practice')
    expect(action.title).toBe('随便聊聊')
    expect(action.cta).toBe('去聊聊')
  })

  it('pendingReviewCount 为 0 不算待巩固', () => {
    const action = decideNextAction(input({ pendingReviewCount: 0 }))
    expect(action.title).not.toBe('上次有几个地方没聊顺')
  })

  it('committed_task 可指定跳转 section', () => {
    const action = decideNextAction(input({
      committedTask: { title: '自选话题', section: 'review' },
    }))
    expect(action.section).toBe('review')
  })
})
