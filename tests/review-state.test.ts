import { describe, expect, it } from 'vitest'
import {
  checkpointAfterSuccessfulReview,
  getReviewCheckpoint,
  isReviewDue,
  nextReviewIntervalDays,
  reviewCheckpointToStage,
} from '../lib/review/state'
import {
  buildNaturalReplayPrompt,
  getReplayContextMarker,
  getReviewGrowthStage,
  parseReviewGrowthEvidence,
  planSuccessfulReplay,
} from '../lib/review/growth-evidence'
import { evaluateReplayTarget } from '../lib/review/replay-evaluator'

const now = new Date('2026-08-04T00:00:00.000Z')

describe('review checkpoint state machine', () => {
  it('prefers the canonical checkpoint over legacy string markers', () => {
    expect(getReviewCheckpoint({
      review_checkpoint: 'scheduled',
      error_pattern: 'grammar-tense:stage-1',
    }, now)).toBe('scheduled')
  })

  it('keeps old stage-1 records in the transfer checkpoint', () => {
    expect(getReviewCheckpoint({ error_pattern: 'grammar-tense:stage-1' }, now)).toBe('transfer')
    expect(reviewCheckpointToStage('transfer')).toBe(1)
  })

  it('recognizes a completed but not yet due review', () => {
    const record = {
      mastery_level: 1,
      next_review_at: '2026-08-05T00:00:00.000Z',
    }
    expect(getReviewCheckpoint(record, now)).toBe('scheduled')
    expect(isReviewDue(record, now)).toBe(false)
    expect(isReviewDue({ ...record, next_review_at: '2026-08-03T00:00:00.000Z' }, now)).toBe(true)
  })

  it('uses mastered as a terminal display state', () => {
    expect(getReviewCheckpoint({ noted_by_user: true }, now)).toBe('mastered')
    expect(isReviewDue({ noted_by_user: true }, now)).toBe(false)
    expect(reviewCheckpointToStage('mastered')).toBe(2)
  })

  it('does not display a legacy noted record with explicit L0 as mastered', () => {
    expect(getReviewCheckpoint({ noted_by_user: true, mastery_level: 0 }, now)).toBe('correction')
  })

  it('maps mastery levels to the promised intervals', () => {
    expect(nextReviewIntervalDays(1)).toBe(1)
    expect(nextReviewIntervalDays(2)).toBe(3)
    expect(nextReviewIntervalDays(3)).toBe(7)
    expect(checkpointAfterSuccessfulReview(1)).toBe('scheduled')
    expect(checkpointAfterSuccessfulReview(3)).toBe('mastered')
  })
})

describe('review growth evidence state machine', () => {
  const target = {
    originalText: 'I would like add cheese.',
    correctedText: 'I would like to add cheese.',
  }
  const evaluation = evaluateReplayTarget('I would like to add cheese.', target)

  it('records independent use before making any transfer claim', () => {
    const plan = planSuccessfulReplay({
      targetId: 'review-1',
      currentMastery: 0,
      observedText: 'I would like to add cheese.',
      evaluation,
      context: 'A friend is choosing toppings for lunch.',
      usedContexts: [],
      recordedAt: '2026-08-09T10:00:00.000Z',
    })

    expect(plan.accepted).toBe(true)
    expect(plan.reason).toBe('independent_use')
    expect(plan.newMastery).toBe(1)
    expect(plan.evidence?.stage).toBe('independent')
    expect(plan.evidence?.recommendedDelayDays).toBe(1)
    expect(plan.isFullyMastered).toBe(false)
  })

  it('requires a genuinely different context for final transfer evidence', () => {
    const previousContext = 'A friend is choosing toppings for lunch.'
    const repeated = planSuccessfulReplay({
      targetId: 'review-1',
      currentMastery: 2,
      observedText: 'I would like to add cheese.',
      evaluation,
      context: previousContext,
      usedContexts: [getReplayContextMarker(previousContext)],
    })

    expect(repeated.accepted).toBe(false)
    expect(repeated.reason).toBe('context_not_novel')
    expect(repeated.evidence).toBeNull()

    const transferred = planSuccessfulReplay({
      targetId: 'review-1',
      currentMastery: 2,
      observedText: 'I would like to add one checked bag.',
      evaluation: evaluateReplayTarget('I would like to add one checked bag.', {
        originalText: 'I would like add one checked bag.',
        correctedText: 'I would like to add one checked bag.',
      }),
      context: 'At an airport counter, a traveler changes a booking.',
      usedContexts: [getReplayContextMarker(previousContext)],
    })

    expect(transferred.accepted).toBe(true)
    expect(transferred.reason).toBe('transfer_use')
    expect(transferred.newMastery).toBe(3)
    expect(transferred.evidence?.stage).toBe('consolidating')
    expect(transferred.evidence?.recommendedDelayDays).toBe(7)
    expect(transferred.isFullyMastered).toBe(false)
    expect(transferred.checkpoint).toBe('scheduled')
  })

  it('requires the delayed retention check before claiming stable mastery', () => {
    const previousContext = 'At an airport counter, a traveler changes a booking.'
    const early = planSuccessfulReplay({
      targetId: 'review-1',
      currentMastery: 3,
      currentCheckpoint: 'scheduled',
      nextReviewAt: '2026-08-16T10:00:00.000Z',
      recordedAt: '2026-08-10T10:00:00.000Z',
      observedText: 'I would like to add breakfast.',
      evaluation: evaluateReplayTarget('I would like to add breakfast.', {
        originalText: 'I would like add breakfast.',
        correctedText: 'I would like to add breakfast.',
      }),
      context: 'At a hotel desk, a guest changes a reservation.',
      usedContexts: [getReplayContextMarker(previousContext)],
    })

    expect(early.accepted).toBe(false)
    expect(early.reason).toBe('retention_not_due')
    expect(early.isFullyMastered).toBe(false)

    const retained = planSuccessfulReplay({
      targetId: 'review-1',
      currentMastery: 3,
      currentCheckpoint: 'scheduled',
      nextReviewAt: '2026-08-16T10:00:00.000Z',
      recordedAt: '2026-08-17T10:00:00.000Z',
      observedText: 'I would like to add breakfast.',
      evaluation: evaluateReplayTarget('I would like to add breakfast.', {
        originalText: 'I would like add breakfast.',
        correctedText: 'I would like to add breakfast.',
      }),
      context: 'At a hotel desk, a guest changes a reservation.',
      usedContexts: [getReplayContextMarker(previousContext)],
    })

    expect(retained.accepted).toBe(true)
    expect(retained.reason).toBe('retention_use')
    expect(retained.evidence?.stage).toBe('transferred')
    expect(retained.evidence?.recommendedDelayDays).toBe(0)
    expect(retained.isFullyMastered).toBe(true)
    expect(retained.checkpoint).toBe('mastered')
  })

  it('does not let a stale completion boolean override an explicit lower mastery level', () => {
    expect(getReviewGrowthStage({ noted_by_user: true, mastery_level: 0 })).toBe('internalizing')
    expect(getReviewGrowthStage({ mastery_level: 2 })).toBe('transfer_ready')
    expect(getReviewGrowthStage({ mastery_level: 3, review_checkpoint: 'scheduled' })).toBe('consolidating')
    expect(getReviewGrowthStage({ mastery_level: 3 })).toBe('transferred')
  })

  it('keeps the model prompt compact and free of mastery tags', () => {
    const prompt = buildNaturalReplayPrompt({
      category: '介词搭配',
      originalText: target.originalText,
      correctedText: target.correctedText,
      phase: 'opening',
    })

    expect(prompt).not.toContain('[RESOLVED')
    expect(prompt).not.toContain('[MASTERED')
    expect(prompt).toContain('Ask no more than one question')
    expect(prompt.length).toBeLessThan(1200)
  })

  it('rejects malformed evidence metadata', () => {
    expect(parseReviewGrowthEvidence({ version: 1, kind: 'guess', targetId: 'review-1' })).toBeNull()
  })
})
