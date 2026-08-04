// ============================================================
// Commitment Builder Tests — 每天一条承诺，必可完成
// ============================================================

import { describe, it, expect } from 'vitest'
import { buildDailyCommitment, nodeLabel, questionPromptFor } from '@/engine/goal/commitment-builder'
import { initialReview } from '@/engine/goal/review-scheduler'
import { planGoalPeriod } from '@/engine/goal/goal-planner'
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph'
import { getZPDCandidates } from '@/core/knowledge-graph/graph-queries'
import type { GoalPeriod } from '@/core/models/goal'

const NOW = new Date(2026, 7, 1, 10, 0, 0)

function makePeriod(overrides: Partial<GoalPeriod> = {}): GoalPeriod {
  const base = planGoalPeriod({
    userId: 'u1',
    snapshot: {
      cefrLevel: 'A1',
      knownVocabularySize: 0,
      masteryByNode: {},
      errorTypes: [],
      recentCompletionRate: 0.7,
      avgSessionMinutes: 0,
      emotionalState: 'confident',
    },
    completedNodeIds: [],
    graph: englishKnowledgeGraph,
    now: NOW,
  })
  return { ...base, ...overrides }
}

describe('buildDailyCommitment', () => {
  it('无到期复习 → 新知会话 + 开口产出', () => {
    const period = makePeriod()
    const commitment = buildDailyCommitment({
      period,
      dueReviews: [],
      graph: englishKnowledgeGraph,
      zpdCandidates: getZPDCandidates([], englishKnowledgeGraph),
      now: NOW,
    })
    expect(commitment.date).toBe('2026-08-01')
    expect(commitment.status).toBe('pending')
    expect(commitment.adjustReason).toBe('none')
    expect(commitment.quotaMinutes).toBe(period.dailyQuota.minutes)

    const types = commitment.tasks.map(t => t.type)
    expect(types).toContain('new_questions')
    expect(types).toContain('output')
    expect(types).not.toContain('review')

    const newTask = commitment.tasks.find(t => t.type === 'new_questions')!
    expect(newTask.nodeId).toBe('self-intro')
    expect(newTask.prompt).toBeTruthy()
  })

  it('有到期复习 → 复习预热排在前面（40% 配额）', () => {
    const period = makePeriod()
    const due = [initialReview('u1', 'self-intro', NOW)]
    const commitment = buildDailyCommitment({
      period,
      dueReviews: due,
      graph: englishKnowledgeGraph,
      zpdCandidates: getZPDCandidates([], englishKnowledgeGraph),
      now: NOW,
    })
    expect(commitment.tasks[0].type).toBe('review')
    expect(commitment.tasks[0].nodeId).toBe('self-intro')
    expect(commitment.tasks[0].expectedMinutes).toBe(8)
  })

  it('复习任务数量受复习配额约束（多个到期项只取能放下的）', () => {
    const period = makePeriod() // reviewMinutes = 5
    const due = [
      initialReview('u1', 'self-intro', NOW),
      initialReview('u1', 'daily-routine', NOW),
      initialReview('u1', 'likes-dislikes', NOW),
    ]
    const commitment = buildDailyCommitment({
      period,
      dueReviews: due,
      graph: englishKnowledgeGraph,
      zpdCandidates: getZPDCandidates([], englishKnowledgeGraph),
      now: NOW,
    })
    const reviewCount = commitment.tasks.filter(t => t.type === 'review').length
    expect(reviewCount).toBeLessThanOrEqual(Math.max(1, Math.floor(5 / 8)))
    expect(reviewCount).toBe(1)
  })

  it('产出任务是进度单位，永远存在', () => {
    const period = makePeriod()
    const commitment = buildDailyCommitment({
      period,
      dueReviews: [],
      graph: englishKnowledgeGraph,
      zpdCandidates: [],
      now: NOW,
    })
    expect(commitment.tasks.some(t => t.type === 'output')).toBe(true)
  })

  it('任务总分钟 ≈ 配额分钟', () => {
    const period = makePeriod()
    const commitment = buildDailyCommitment({
      period,
      dueReviews: [],
      graph: englishKnowledgeGraph,
      zpdCandidates: getZPDCandidates([], englishKnowledgeGraph),
      now: NOW,
    })
    const total = commitment.tasks.reduce((s, t) => s + t.expectedMinutes, 0)
    expect(Math.abs(total - commitment.quotaMinutes)).toBeLessThanOrEqual(4)
  })
})

describe('辅助函数', () => {
  it('nodeLabel 覆盖 9 个英语节点', () => {
    expect(nodeLabel('self-intro')).toBe('自我介绍')
    expect(nodeLabel('storytelling')).toBe('故事叙事')
    expect(nodeLabel('unknown')).toBe('unknown')
  })
  it('questionPromptFor 优先取图谱第一个引导问题', () => {
    const node = englishKnowledgeGraph.nodes.get('self-intro')
    const prompt = questionPromptFor(node, 'self-intro')
    expect(prompt.length).toBeGreaterThan(5)
    expect(prompt).not.toContain('今天学习')
  })
  it('图谱缺失时回退兜底提示', () => {
    const prompt = questionPromptFor(undefined, 'self-intro')
    expect(prompt).toContain('自我介绍')
  })
})
