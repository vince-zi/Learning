// ============================================================
// Mastery Tests — 掌握度 0→1 连续量
// ============================================================

import { describe, it, expect } from 'vitest'
import {
  computeMasteryDelta,
  applyMastery,
  isNodeCompleted,
  masteryLevelLabel,
} from '@/engine/goal/mastery'

describe('computeMasteryDelta', () => {
  it('结构 × 0.3 + 质量 × 0.7', () => {
    expect(computeMasteryDelta(1, 1)).toBe(1)
    expect(computeMasteryDelta(0.5, 0.5)).toBe(0.5)
    expect(computeMasteryDelta(0.94, 0.68)).toBe(0.76) // 0.94×0.3 + 0.68×0.7 = 0.758 → 0.76
  })
  it('结构 0 / 质量 0 → 0', () => {
    expect(computeMasteryDelta(0, 0)).toBe(0)
  })
})

describe('applyMastery', () => {
  it('增量累积，clamp 0-1', () => {
    expect(applyMastery(0.5, 0.3)).toBe(0.8)
    expect(applyMastery(0.9, 0.2)).toBe(1)
    expect(applyMastery(0.1, -0.05)).toBe(0.05)
    expect(applyMastery(0.02, -0.05)).toBe(0)
  })
})

describe('isNodeCompleted', () => {
  it('掌握度 ≥0.8 才算完成', () => {
    expect(isNodeCompleted(0.8)).toBe(true)
    expect(isNodeCompleted(0.79)).toBe(false)
    expect(isNodeCompleted(1)).toBe(true)
  })
  it('支持自定义目标', () => {
    expect(isNodeCompleted(0.5, 0.5)).toBe(true)
    expect(isNodeCompleted(0.5, 0.6)).toBe(false)
  })
})

describe('masteryLevelLabel', () => {
  it('档位文案随掌握度变化', () => {
    expect(masteryLevelLabel(0)).toBe('未开始')
    expect(masteryLevelLabel(0.2)).toBe('刚起步')
    expect(masteryLevelLabel(0.5)).toBe('练习中')
    expect(masteryLevelLabel(0.7)).toBe('接近掌握')
    expect(masteryLevelLabel(0.9)).toBe('已掌握')
  })
})
