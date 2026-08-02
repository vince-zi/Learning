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
