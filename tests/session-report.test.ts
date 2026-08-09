import { describe, expect, it } from 'vitest'
import {
  buildSessionReportFacts,
  createSessionReport,
  getFallbackNarrative,
  parseSessionReportNarrative,
} from '@/lib/learning/session-report'

describe('session settlement report facts', () => {
  it('only counts a later exact correction as independent reuse', () => {
    const facts = buildSessionReportFacts({
      messages: [
        { role: 'user', content: '[INIT_FREE_CONVERSATION]', created_at: '2026-08-02T09:00:00.000Z' },
        { role: 'user', content: 'I go yesterday.', created_at: '2026-08-02T09:01:00.000Z' },
        { role: 'assistant', content: 'Try the past tense.', created_at: '2026-08-02T09:01:10.000Z' },
        { role: 'user', content: 'I went yesterday.', created_at: '2026-08-02T09:02:00.000Z' },
        { role: 'user', content: 'I am interesting in music.', created_at: '2026-08-02T09:03:00.000Z' },
      ],
      errors: [
        {
          id: 'error-tense',
          original_text: 'I go yesterday.',
          corrected_text: 'I went yesterday.',
          error_type: 'grammar-tense',
          noted_by_user: false,
          created_at: '2026-08-02T09:01:05.000Z',
        },
        {
          id: 'error-preposition',
          original_text: 'I am interesting in music.',
          corrected_text: 'I am interested in music.',
          error_type: 'grammar-preposition',
          noted_by_user: false,
          created_at: '2026-08-02T09:03:05.000Z',
        },
      ],
    })

    expect(facts.stats.userTurns).toBe(3)
    expect(facts.stats.assistantTurns).toBe(1)
    expect(facts.stats.errorsDetected).toBe(2)
    expect(facts.stats.independentUses).toBe(1)
    expect(facts.evidence.find(item => item.id === 'error-tense')?.status).toBe('independent')
    expect(facts.evidence.find(item => item.id === 'error-preposition')?.status).toBe('needs_review')
    expect(facts.nextAction.kind).toBe('review')
    expect(facts.nextAction.targetErrorId).toBe('error-preposition')
    expect(facts.mastery.status).toBe('partial')
  })

  it('does not claim mastery when this round has no verifiable error evidence', () => {
    const facts = buildSessionReportFacts({
      messages: [
        { role: 'user', content: 'I talked about my weekend.', created_at: '2026-08-02T10:00:00.000Z' },
        { role: 'assistant', content: 'Tell me more.', created_at: '2026-08-02T10:01:00.000Z' },
      ],
      errors: [],
    })

    expect(facts.mastery.status).toBe('not_tested')
    expect(facts.mastery.detail).toContain('不会用一段泛化评价')
    expect(facts.nextAction.kind).toBe('continue')
    expect(getFallbackNarrative(facts).summary).toContain('暂不对')
  })

  it('includes a replay target completed in this session as resolved evidence', () => {
    const facts = buildSessionReportFacts({
      messages: [
        { role: 'user', content: 'I would like to add cheese.', created_at: '2026-08-09T09:00:00.000Z' },
        { role: 'assistant', content: 'That sounds great.', created_at: '2026-08-09T09:00:05.000Z' },
      ],
      errors: [
        {
          id: 'older-review-target',
          original_text: 'I would like add cheese.',
          corrected_text: 'I would like to add cheese.',
          error_type: 'grammar-preposition',
          noted_by_user: false,
          resolved_in_session: true,
          created_at: '2026-08-01T09:00:00.000Z',
        },
      ],
    })

    expect(facts.evidence).toHaveLength(1)
    expect(facts.evidence[0].id).toBe('older-review-target')
    expect(facts.evidence[0].status).toBe('resolved')
    expect(facts.stats.resolvedIssues).toBe(1)
  })

  it('distinguishes new-context transfer evidence from a generic resolved flag', () => {
    const facts = buildSessionReportFacts({
      messages: [
        { role: 'user', content: 'I would like to add one checked bag.', created_at: '2026-08-09T10:00:00.000Z' },
        { role: 'assistant', content: 'Of course. How heavy is it?', created_at: '2026-08-09T10:00:05.000Z' },
      ],
      errors: [
        {
          id: 'transfer-target',
          original_text: 'I would like add cheese.',
          corrected_text: 'I would like to add cheese.',
          error_type: 'grammar-preposition',
          resolved_in_session: true,
          review_evidence: {
            version: 1,
            targetId: 'transfer-target',
            kind: 'transfer_use',
            stage: 'transferred',
            previousMastery: 2,
            masteryLevel: 3,
            observedText: 'I would like to add one checked bag.',
            referenceText: 'I would like to add one checked bag.',
            score: 1,
            recordedAt: '2026-08-09T10:00:00.000Z',
            title: '这次迁移已经有证据了',
            detail: '在新的机场场景中自然用出。',
            nextAction: '继续自由聊天。',
          },
          created_at: '2026-08-01T09:00:00.000Z',
        },
      ],
    })

    expect(facts.evidence[0].status).toBe('transferred')
    expect(facts.evidence[0].independentUse).toBe('I would like to add one checked bag.')
    expect(facts.stats.transferUses).toBe(1)
    expect(facts.stats.independentUses).toBe(0)
    expect(facts.mastery.status).toBe('transferred')
    expect(facts.nextAction.kind).toBe('continue')
  })

  it('rejects incomplete model narratives so the deterministic fallback remains the source of truth', () => {
    expect(parseSessionReportNarrative({ title: '标题', summary: '摘要', insight: '感悟', tags: [] })).toBeNull()
    expect(parseSessionReportNarrative({
      title: '时态',
      summary: '基于证据的摘要',
      insight: '下一次继续使用',
      tags: ['时态'],
    })).toEqual({
      title: '时态',
      summary: '基于证据的摘要',
      insight: '下一次继续使用',
      tags: ['时态'],
    })
  })

  it('creates a versioned report that can be persisted as one JSON document', () => {
    const facts = buildSessionReportFacts({ messages: [], errors: [] })
    const report = createSessionReport({ sessionId: 'session-1', facts, generatedAt: '2026-08-02T12:00:00.000Z' })

    expect(report.version).toBe(1)
    expect(report.sessionId).toBe('session-1')
    expect(report.generatedAt).toBe('2026-08-02T12:00:00.000Z')
    expect(report.narrative.title).toBeTruthy()
  })
})
