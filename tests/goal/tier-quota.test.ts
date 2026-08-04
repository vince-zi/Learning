// ============================================================
// Tier Quota Tests — 配额分档器（分桶判定）
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  decideQuotaTier,
  cefrBand,
  dailyUnitsForTier,
  dailyMinutesForTier,
  expectedDaysToNextNode,
  TIER_QUOTA_CONFIG,
} from '@/engine/goal/tier-quota'
import type { CefrLevel, EmotionalState } from '@/core/models/learner'

function decide(cefrLevel: CefrLevel, rate: number, emotionalState: EmotionalState = 'confident') {
  return decideQuotaTier({ cefrLevel, recentCompletionRate: rate, emotionalState })
}

describe('情绪一票否决', () => {
  it('文档点名边界：情绪低落但 CEFR 很高 → 必须最低档', () => {
    expect(decide('C2', 0.95, 'frustrated')).toBe('lowest')
    expect(decide('C2', 0.95, 'anxious')).toBe('lowest')
  })
  it('情绪一票否决时不看完成率', () => {
    expect(decide('B1', 0.1, 'frustrated')).toBe('lowest')
    expect(decide('A1', 1.0, 'anxious')).toBe('lowest')
  })
  it('正常情绪不受影响', () => {
    expect(decide('C2', 0.95, 'confident')).toBe('high')
    expect(decide('A1', 0.7, 'excited')).toBe('low')
  })
})

describe('矩阵判定（完成率 × CEFR 带）', () => {
  it('≥85%：A1-A2→中档  B1-B2→中档  C1-C2→高档', () => {
    expect(decide('A1', 0.9)).toBe('medium')
    expect(decide('A2', 1.0)).toBe('medium')
    expect(decide('B1', 0.95)).toBe('medium')
    expect(decide('B2', 0.88)).toBe('medium')
    expect(decide('C1', 0.9)).toBe('high')
    expect(decide('C2', 0.95)).toBe('high')
  })
  it('50%-85%：A1-A2→低档  B1-B2→中档  C1-C2→中档', () => {
    expect(decide('A1', 0.6)).toBe('low')
    expect(decide('A2', 0.7)).toBe('low')
    expect(decide('B1', 0.6)).toBe('medium')
    expect(decide('B2', 0.8)).toBe('medium')
    expect(decide('C1', 0.6)).toBe('medium')
    expect(decide('C2', 0.55)).toBe('medium')
  })
  it('<50%：A1-A2→最低档  B1-B2→低档  C1-C2→低档', () => {
    expect(decide('A1', 0.3)).toBe('lowest')
    expect(decide('A2', 0.49)).toBe('lowest')
    expect(decide('B1', 0.3)).toBe('low')
    expect(decide('B2', 0.4)).toBe('low')
    expect(decide('C1', 0.2)).toBe('low')
    expect(decide('C2', 0.0)).toBe('low')
  })
})

describe('完成率阈值边界', () => {
  it('0.85 命中高档阈值，0.8499 落入中档区间', () => {
    expect(decide('C1', 0.85)).toBe('high')
    expect(decide('C1', 0.8499)).toBe('medium')
  })
  it('0.5 命中中档阈值，0.4999 落入低档区间', () => {
    expect(decide('B1', 0.5)).toBe('medium')
    expect(decide('B1', 0.4999)).toBe('low')
  })
})

describe('档位 → 单元数/分钟数', () => {
  it('最低 1 / 低 2 / 中 3 / 高 4（封顶）', () => {
    expect(dailyUnitsForTier('lowest')).toBe(1)
    expect(dailyUnitsForTier('low')).toBe(2)
    expect(dailyUnitsForTier('medium')).toBe(3)
    expect(dailyUnitsForTier('high')).toBe(4)
  })
  it('高档是最大值 — 状态再好也不加码', () => {
    expect(TIER_QUOTA_CONFIG.unitsByTier.high).toBe(Math.max(...Object.values(TIER_QUOTA_CONFIG.unitsByTier)))
  })
  it('分钟数 = 单元数 × 13', () => {
    expect(dailyMinutesForTier('lowest')).toBe(13)
    expect(dailyMinutesForTier('medium')).toBe(39)
    expect(dailyMinutesForTier('high')).toBe(52)
  })
})

describe('周期规划器（预计天数，仅展示）', () => {
  it('A1 中档（3 单元/天，每节点 4 单元）→ 2 天', () => {
    expect(expectedDaysToNextNode('medium', 'A1')).toBe(2)
  })
  it('C1 高档（4 单元/天，每节点 8 单元）→ 2 天', () => {
    expect(expectedDaysToNextNode('high', 'C1')).toBe(2)
  })
  it('A1 最低档（1 单元/天，每节点 4 单元）→ 4 天', () => {
    expect(expectedDaysToNextNode('lowest', 'A1')).toBe(4)
  })
  it('B2 低档（2 单元/天，每节点 6 单元）→ 3 天', () => {
    expect(expectedDaysToNextNode('low', 'B2')).toBe(3)
  })
})

describe('cefrBand', () => {
  it('A1-A2 → low，B1-B2 → mid，C1-C2 → high', () => {
    expect(cefrBand('A1')).toBe('low')
    expect(cefrBand('A2')).toBe('low')
    expect(cefrBand('B1')).toBe('mid')
    expect(cefrBand('B2')).toBe('mid')
    expect(cefrBand('C1')).toBe('high')
    expect(cefrBand('C2')).toBe('high')
  })
})
