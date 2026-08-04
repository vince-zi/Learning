// ============================================================
// Calibrator Tests — 系统自我修正
// ============================================================

import { describe, it, expect } from 'vitest'
import { calibrate } from '@/engine/goal/calibrator'
import type { GoalSessionRecord } from '@/core/models/goal'

const NOW = new Date(2026, 7, 8, 10, 0, 0) // 周六

function record(date: string, completed: boolean, overrides: Partial<GoalSessionRecord> = {}): GoalSessionRecord {
  return {
    id: `r_${date}_${completed}`,
    userId: 'u1',
    goalPeriodId: 'period',
    commitmentId: 'commit',
    recordType: 'new',
    nodeId: 'self-intro',
    plannedMinutes: 13,
    actualMinutes: 12,
    completed,
    structuralScore: 0.8,
    qualityScore: 0.7,
    masteryDelta: 0.5,
    sentencesProduced: 4,
    errorTypes: [],
    emotionalState: 'confident',
    createdAt: `${date}T10:00:00.000Z`,
    ...overrides,
  }
}

describe('calibrate', () => {
  it('速率达标（1/1）→ 配额系数保持 1', () => {
    const state = calibrate({
      userId: 'u1',
      cefrLevel: 'A1',
      records: [record('2026-08-01', true), record('2026-08-02', true)],
      completedInPeriod: 1,
      expectedNodes: 1,
      now: NOW,
    })
    expect(state.speedFactor).toBe(1)
    expect(state.quotaMultiplier).toBe(1)
  })

  it('速率落后（0/2）→ speedFactor 0，配额系数弃用保持 1（降档已改为档位级）', () => {
    const state = calibrate({
      userId: 'u1',
      cefrLevel: 'A1',
      records: [record('2026-08-01', false)],
      completedInPeriod: 0,
      expectedNodes: 2,
      now: NOW,
    })
    expect(state.speedFactor).toBe(0)
    expect(state.quotaMultiplier).toBe(1)
  })

  it('速率超标（3/2）→ speedFactor 1.5，配额系数保持 1', () => {
    const state = calibrate({
      userId: 'u1',
      cefrLevel: 'A1',
      records: [],
      completedInPeriod: 3,
      expectedNodes: 2,
      now: NOW,
    })
    expect(state.speedFactor).toBe(1.5)
    expect(state.quotaMultiplier).toBe(1)
  })

  it('周末完成率显著低于工作日 → 周末系数 0.8（默默调合理）', () => {
    const records = [
      record('2026-08-03', true),  // 周一
      record('2026-08-04', true),  // 周二
      record('2026-08-05', true),  // 周三
      record('2026-08-06', true),  // 周四
      record('2026-08-07', true),  // 周五
      record('2026-08-08', false), // 周六
      record('2026-08-09', false), // 周日
    ]
    const state = calibrate({
      userId: 'u1',
      cefrLevel: 'A1',
      records,
      completedInPeriod: 1,
      expectedNodes: 1,
      now: NOW,
    })
    expect(state.weekendFactor).toBe(0.8)
  })

  it('周末也稳定完成 → 周末系数保持 1', () => {
    const records = [
      record('2026-08-03', true),
      record('2026-08-04', true),
      record('2026-08-05', true),
      record('2026-08-08', true), // 周六
      record('2026-08-09', true), // 周日
    ]
    const state = calibrate({
      userId: 'u1',
      cefrLevel: 'A1',
      records,
      completedInPeriod: 1,
      expectedNodes: 1,
      now: NOW,
    })
    expect(state.weekendFactor).toBe(1)
  })

  it('无记录 → 中性值，不惩罚', () => {
    const state = calibrate({
      userId: 'u1',
      cefrLevel: 'A1',
      records: [],
      completedInPeriod: 0,
      expectedNodes: 2,
      now: NOW,
    })
    expect(state.recentCompletionRate).toBe(0.7)
    expect(state.quotaMultiplier).toBe(1)
    expect(state.weekendFactor).toBe(1)
  })
})
