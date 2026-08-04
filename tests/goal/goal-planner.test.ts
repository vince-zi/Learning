// ============================================================
// Goal Planner Tests — 目标由配额正推，绝不倒推
// ============================================================

import { describe, it, expect } from 'vitest'
import { planGoalPeriod, estimatedNodeMinutes, PLANNER_CONFIG } from '@/engine/goal/goal-planner'
import { buildKnowledgeSnapshot } from '@/engine/goal/knowledge-snapshot'
import type { KnowledgeSnapshot } from '@/core/models/goal'
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph'

const NOW = new Date(2026, 7, 1, 10, 0, 0) // 2026-08-01

function snapshot(overrides: Partial<KnowledgeSnapshot> = {}): KnowledgeSnapshot {
  return {
    cefrLevel: 'A1',
    knownVocabularySize: 0,
    masteryByNode: {},
    errorTypes: [],
    recentCompletionRate: 0.7,
    avgSessionMinutes: 0,
    emotionalState: 'confident',
    ...overrides,
  }
}

describe('estimatedNodeMinutes', () => {
  it('难度 1 → 60 分钟（≈2-3 次会话）', () => {
    const node = englishKnowledgeGraph.nodes.get('self-intro')!
    expect(estimatedNodeMinutes(node)).toBe(60)
  })
})

describe('planGoalPeriod', () => {
  it('新用户（A1，无完成节点）：只承诺 ZPD 内第一个节点，不承诺锁定节点', () => {
    const period = planGoalPeriod({
      userId: 'u1',
      snapshot: snapshot(),
      completedNodeIds: [],
      graph: englishKnowledgeGraph,
      now: NOW,
    })
    expect(period.status).toBe('active')
    expect(period.horizonDays).toBe(14)
    expect(period.startDate).toBe('2026-08-01')
    expect(period.endDate).toBe('2026-08-14')
    // 只承诺已解锁的节点（ZPD 候选 = self-intro）
    expect(period.knowledgeGoals.length).toBeGreaterThanOrEqual(1)
    expect(period.knowledgeGoals[0].nodeId).toBe('self-intro')
    expect(period.knowledgeGoals[0].targetMastery).toBe(0.8)
  })

  it('每日配额由知识量分桶正推：A1 + 70% 完成率 → 低档 2 单元 26 分钟', () => {
    const period = planGoalPeriod({
      userId: 'u1',
      snapshot: snapshot(),
      completedNodeIds: [],
      graph: englishKnowledgeGraph,
      now: NOW,
    })
    expect(period.dailyQuota.tier).toBe('low')
    expect(period.dailyQuota.units).toBe(2)
    expect(period.dailyQuota.minutes).toBe(26)
    expect(period.dailyQuota.newMinutes + period.dailyQuota.reviewMinutes).toBe(26)
    // 预计天数到下一节点（仅展示）
    expect(period.estimatedDaysToNextNode).toBe(2) // 低档 2 单元/天，每节点 4 单元 → 2 天
  })

  it('产出目标与复习目标同源同配额，互相约束', () => {
    const period = planGoalPeriod({
      userId: 'u1',
      snapshot: snapshot(),
      completedNodeIds: [],
      graph: englishKnowledgeGraph,
      now: NOW,
    })
    expect(period.outputGoals.targetSentences).toBeGreaterThanOrEqual(20)
    expect(period.reviewGoals.targetReviews).toBeGreaterThanOrEqual(period.knowledgeGoals.length)
  })

  it('完成 self-intro 后：承诺 ZPD 内全部已解锁节点（不包含已完成节点）', () => {
    const period = planGoalPeriod({
      userId: 'u1',
      snapshot: snapshot(),
      completedNodeIds: ['self-intro'],
      graph: englishKnowledgeGraph,
      now: NOW,
    })
    // 低档 26 分钟/天 支撑 3 个节点，但 ZPD 候选只有 2 个 → 目标 = min(配额, 已解锁)
    expect(period.dailyQuota.tier).toBe('low')
    expect(period.knowledgeGoals.length).toBe(2)
    expect(period.knowledgeGoals.every(g => g.nodeId !== 'self-intro')).toBe(true)
    expect(period.knowledgeGoals[0].nodeId).toBe('daily-routine')
  })

  it('带宽扩展：完成率 ≥85% → 中档 3 单元，目标节点数到上限（封顶 3）', () => {
    const period = planGoalPeriod({
      userId: 'u1',
      snapshot: snapshot({ cefrLevel: 'A1', recentCompletionRate: 0.95 }),
      completedNodeIds: ['self-intro', 'daily-routine', 'likes-dislikes'],
      graph: englishKnowledgeGraph,
      now: NOW,
    })
    expect(period.dailyQuota.tier).toBe('medium')
    expect(period.dailyQuota.units).toBe(3)
    // 候选 = everyday-situations / question-asking / opinion-expression → 配额足够 → 封顶 3
    expect(period.knowledgeGoals.length).toBe(PLANNER_CONFIG.maxGoalNodes)
  })

  it('目标节点数封顶 3（防贪心）', () => {
    const period = planGoalPeriod({
      userId: 'u1',
      snapshot: snapshot({ cefrLevel: 'B2' }),
      completedNodeIds: ['self-intro', 'daily-routine', 'likes-dislikes'],
      graph: englishKnowledgeGraph,
      now: NOW,
    })
    expect(period.knowledgeGoals.length).toBeLessThanOrEqual(PLANNER_CONFIG.maxGoalNodes)
  })

  it('周期 id 确定性（同用户同日规划 → 同 id）', () => {
    const a = planGoalPeriod({ userId: 'u1', snapshot: snapshot(), completedNodeIds: [], graph: englishKnowledgeGraph, now: NOW })
    const b = planGoalPeriod({ userId: 'u1', snapshot: snapshot(), completedNodeIds: [], graph: englishKnowledgeGraph, now: NOW })
    expect(a.id).toBe(b.id)
  })

  it('降档覆盖（tierOverride）→ 档位与单元数被覆盖', () => {
    const period = planGoalPeriod({
      userId: 'u1',
      snapshot: snapshot({ cefrLevel: 'C2', recentCompletionRate: 0.95 }),
      completedNodeIds: [],
      graph: englishKnowledgeGraph,
      tierOverride: 'lowest', // 模拟情绪降档
      now: NOW,
    })
    expect(period.dailyQuota.tier).toBe('lowest')
    expect(period.dailyQuota.units).toBe(1)
    expect(period.dailyQuota.minutes).toBe(13)
  })
})

describe('buildKnowledgeSnapshot 与规划器对接', () => {
  it('无档案无记录 → A1 兜底，中性完成率', () => {
    const snap = buildKnowledgeSnapshot({ masteryByNode: {}, records: [], now: NOW })
    expect(snap.cefrLevel).toBe('A1')
    expect(snap.recentCompletionRate).toBe(0.7)
    expect(snap.emotionalState).toBe('confident')
  })
})
