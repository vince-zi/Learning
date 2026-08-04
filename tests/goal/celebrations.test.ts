// ============================================================
// Celebrations Tests — 模式追踪（彩蛋/复发/记忆回放）
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  findCelebrationCandidate,
  detectRegression,
  pickMemoryRecall,
} from '@/engine/goal/celebrations'
import type { ErrorRecordInput } from '@/engine/goal/celebrations'

function err(overrides: Partial<ErrorRecordInput> & { errorType: string; createdAt: string }): ErrorRecordInput {
  return {
    id: `${overrides.errorType}-${overrides.createdAt}`,
    sessionId: null,
    originalText: `example ${overrides.errorType}`,
    ...overrides,
  }
}

const DAY = 86400000
const now = Date.now()
const iso = (msAgo: number) => new Date(now - msAgo).toISOString()

describe('findCelebrationCandidate — 正向进步检测', () => {
  const recentSessions = ['s1', 's2', 's3'] // 最近 3 次完成会话

  it('高频类型 + 最近 3 会话未犯 → 返回候选（含历史例句）', () => {
    const records = [
      err({ errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's-old1' }),
      err({ errorType: 'grammar-tense', createdAt: iso(25 * DAY), sessionId: 's-old2' }),
      err({ errorType: 'grammar-tense', createdAt: iso(20 * DAY), sessionId: 's-old3' }),
    ]
    const candidate = findCelebrationCandidate({ records, recentSessionIds: recentSessions })
    expect(candidate).not.toBeNull()
    expect(candidate!.errorType).toBe('grammar-tense')
    expect(candidate!.cleanSessions).toBe(3)
    expect(candidate!.examples.length).toBeGreaterThan(0)
  })

  it('频率不足（2 次）→ 不庆祝', () => {
    const records = [
      err({ errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's1' }),
      err({ errorType: 'grammar-tense', createdAt: iso(20 * DAY), sessionId: 's2' }),
    ]
    expect(findCelebrationCandidate({ records, recentSessionIds: recentSessions })).toBeNull()
  })

  it('已庆祝过的类型 → 去重不庆祝', () => {
    const records = [
      err({ errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's-old', celebratedAt: iso(10 * DAY) }),
      err({ errorType: 'grammar-tense', createdAt: iso(20 * DAY), sessionId: 's-old2' }),
      err({ errorType: 'grammar-tense', createdAt: iso(15 * DAY), sessionId: 's-old3' }),
    ]
    expect(findCelebrationCandidate({ records, recentSessionIds: recentSessions })).toBeNull()
  })

  it('最近会话还在犯 → 不庆祝（证据不足）', () => {
    const records = [
      err({ errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's1' }),
      err({ errorType: 'grammar-tense', createdAt: iso(20 * DAY), sessionId: 's2' }),
      err({ errorType: 'grammar-tense', createdAt: iso(1 * DAY), sessionId: 's3' }), // 昨天还在犯
    ]
    expect(findCelebrationCandidate({ records, recentSessionIds: recentSessions })).toBeNull()
  })

  it('多个候选 → 频率最高者优先', () => {
    const records = [
      err({ errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's-old' }),
      err({ errorType: 'grammar-tense', createdAt: iso(25 * DAY), sessionId: 's-old' }),
      err({ errorType: 'grammar-tense', createdAt: iso(20 * DAY), sessionId: 's-old' }),
      err({ errorType: 'grammar-article', createdAt: iso(30 * DAY), sessionId: 's-old' }),
      err({ errorType: 'grammar-article', createdAt: iso(25 * DAY), sessionId: 's-old' }),
    ]
    const candidate = findCelebrationCandidate({ records, recentSessionIds: recentSessions })
    expect(candidate!.errorType).toBe('grammar-tense') // 3 次 > 2 次
  })

  it('无记录 / 全在最近会话 → null', () => {
    expect(findCelebrationCandidate({ records: [], recentSessionIds: recentSessions })).toBeNull()
  })
})

describe('detectRegression — 负向复发检测', () => {
  it('已庆祝类型再次出现 → 标记复发（返回被复发的记录）', () => {
    const celebrated = err({
      errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's-old',
      celebratedAt: iso(10 * DAY),
    })
    const regression = detectRegression({ records: [celebrated], newlyErrorType: 'grammar-tense' })
    expect(regression).not.toBeNull()
    expect(regression!.id).toBe(celebrated.id)
  })

  it('未庆祝过的类型 → 不是复发', () => {
    const records = [err({ errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's1' })]
    expect(detectRegression({ records, newlyErrorType: 'grammar-tense' })).toBeNull()
  })

  it('已经标记过复发的 → 不重复标记', () => {
    const records = [err({
      errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's-old',
      celebratedAt: iso(10 * DAY), regressedAt: iso(5 * DAY),
    })]
    expect(detectRegression({ records, newlyErrorType: 'grammar-tense' })).toBeNull()
  })

  it('不同类型 → 不是复发', () => {
    const records = [err({
      errorType: 'grammar-tense', createdAt: iso(30 * DAY), sessionId: 's-old',
      celebratedAt: iso(10 * DAY),
    })]
    expect(detectRegression({ records, newlyErrorType: 'grammar-article' })).toBeNull()
  })
})

describe('pickMemoryRecall — 记忆回放', () => {
  it('用户消息命中记忆值关键词 → 回放该条', () => {
    const memory = {
      pet: { val: 'I have a cat named Mochi', t: Date.now() },
      job: { val: 'works as an engineer', t: Date.now() },
    }
    const recall = pickMemoryRecall({ memoryKv: memory, userMessage: 'My cat is so cute today' })
    expect(recall).not.toBeNull()
    expect(recall!.key).toBe('pet')
  })

  it('稳定键优先（同时命中多个）', () => {
    const memory = {
      today_mood: { val: 'feeling happy about my cat', t: Date.now() },
      pet: { val: 'has a cat', t: Date.now() },
    }
    const recall = pickMemoryRecall({ memoryKv: memory, userMessage: 'I love my cat' })
    expect(recall!.key).toBe('pet') // 稳定键 pet 优先于 today_mood
  })

  it('未命中 → null', () => {
    const memory = { pet: { val: 'has a cat', t: Date.now() } }
    expect(pickMemoryRecall({ memoryKv: memory, userMessage: 'what is the weather' })).toBeNull()
  })

  it('空记忆 → null', () => {
    expect(pickMemoryRecall({ memoryKv: {}, userMessage: 'hello' })).toBeNull()
  })
})
