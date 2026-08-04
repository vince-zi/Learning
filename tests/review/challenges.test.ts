// ============================================================
// Review Challenge Tests — 出题去重（防线 2）
// ============================================================

import { describe, it, expect } from 'vitest'
import { pickUnusedChallenge, LOCAL_TRANSLATION_CHALLENGES } from '@/lib/review/challenges'

const tenseChallenges = LOCAL_TRANSLATION_CHALLENGES['grammar-tense']
const CORRECT = 'I went to a great restaurant yesterday'

describe('pickUnusedChallenge — 出题去重', () => {
  it('排除已用过的题目：不会返回 used 中的任何题', () => {
    const used = tenseChallenges.slice(0, 4).map(c => c.cn)
    for (let i = 0; i < 20; i++) {
      const { cn } = pickUnusedChallenge(CORRECT, tenseChallenges, used, 'seed')
      expect(used).not.toContain(cn)
    }
  })

  it('used 为空 → 正常出题', () => {
    const { challenge } = pickUnusedChallenge(CORRECT, tenseChallenges, [], 'seed')
    expect(challenge.cn).toBeTruthy()
    expect(challenge.en).toBeTruthy()
  })

  it('题库全部用完 → 清空重出（允许循环，不崩溃）', () => {
    const used = tenseChallenges.map(c => c.cn)
    const { cn } = pickUnusedChallenge(CORRECT, tenseChallenges, used, 'seed')
    expect(cn).toBeTruthy()
  })

  it('同一错题连续多次出题：前 N 次不重复（直到题库耗尽）', () => {
    const seen = new Set<string>()
    let used: string[] = []
    for (let i = 0; i < tenseChallenges.length; i++) {
      const { cn } = pickUnusedChallenge(CORRECT, tenseChallenges, used, 'seed')
      expect(seen.has(cn)).toBe(false) // 题库未耗尽前绝不重复
      seen.add(cn)
      used = [...used, cn]
    }
    expect(seen.size).toBe(tenseChallenges.length)
  })

  it('used 中有未知题（历史数据）→ 不影响', () => {
    const { cn } = pickUnusedChallenge(CORRECT, tenseChallenges, ['不存在的题目'], 'seed')
    expect(cn).toBeTruthy()
  })

  it('无错误类型题库 → 用全局题库兜底', () => {
    const { cn } = pickUnusedChallenge(CORRECT, [], [], 'seed')
    expect(cn).toBeTruthy()
  })
})
