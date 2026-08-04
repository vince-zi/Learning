import { describe, expect, it } from 'vitest'
import {
  checkpointAfterSuccessfulReview,
  getReviewCheckpoint,
  isReviewDue,
  nextReviewIntervalDays,
  reviewCheckpointToStage,
} from '../lib/review/state'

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

  it('maps mastery levels to the promised intervals', () => {
    expect(nextReviewIntervalDays(1)).toBe(1)
    expect(nextReviewIntervalDays(2)).toBe(3)
    expect(nextReviewIntervalDays(3)).toBe(7)
    expect(checkpointAfterSuccessfulReview(1)).toBe('scheduled')
    expect(checkpointAfterSuccessfulReview(3)).toBe('mastered')
  })
})
