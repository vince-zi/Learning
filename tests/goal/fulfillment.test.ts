// ============================================================
// Fulfillment Tests — 履约判定 + 降档逻辑（需求2）
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  isFulfilled,
  shouldDowngradeByRate,
  shouldDowngradeByEmotion,
  downgradeTier,
} from '@/engine/goal/fulfillment'

describe('isFulfilled — 投入即履约，不看质量', () => {
  it('单元数 ≥ 档位要求 → 完成', () => {
    expect(isFulfilled(3, 3)).toBe(true)
    expect(isFulfilled(4, 3)).toBe(true)
  })
  it('单元数不足 → 未完成', () => {
    expect(isFulfilled(1, 3)).toBe(false)
    expect(isFulfilled(0, 1)).toBe(false)
  })
})

describe('shouldDowngradeByRate — 连续 3 天完成率 <50%', () => {
  it('3 天完成 0-1 天（≤33%）→ 降档', () => {
    expect(shouldDowngradeByRate(0)).toBe(true)
    expect(shouldDowngradeByRate(1)).toBe(true)
  })
  it('3 天完成 ≥2 天（≥67%）→ 不降档', () => {
    expect(shouldDowngradeByRate(2)).toBe(false)
    expect(shouldDowngradeByRate(3)).toBe(false)
  })
})

describe('shouldDowngradeByEmotion — 单日情绪降档', () => {
  it('frustrated / anxious → 降档', () => {
    expect(shouldDowngradeByEmotion('frustrated')).toBe(true)
    expect(shouldDowngradeByEmotion('anxious')).toBe(true)
  })
  it('正常情绪 / 无情绪 → 不降档', () => {
    expect(shouldDowngradeByEmotion('confident')).toBe(false)
    expect(shouldDowngradeByEmotion('bored')).toBe(false)
    expect(shouldDowngradeByEmotion(undefined)).toBe(false)
  })
})

describe('downgradeTier — 无声降一档', () => {
  it('high→medium→low→lowest，最低档不再降', () => {
    expect(downgradeTier('high')).toBe('medium')
    expect(downgradeTier('medium')).toBe('low')
    expect(downgradeTier('low')).toBe('lowest')
    expect(downgradeTier('lowest')).toBe('lowest')
  })
})
