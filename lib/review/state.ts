export const REVIEW_CHECKPOINTS = [
  'correction',
  'transfer',
  'scheduled',
  'mastered',
] as const

export type ReviewCheckpoint = (typeof REVIEW_CHECKPOINTS)[number]

export interface ReviewStateRecord {
  review_checkpoint?: unknown
  reviewCheckpoint?: unknown
  noted_by_user?: boolean | null
  notedByUser?: boolean | null
  error_pattern?: string | null
  errorPattern?: string | null
  mastery_level?: number | null
  masteryLevel?: number | null
  next_review_at?: string | null
  nextReviewAt?: string | null
}

const CHECKPOINT_SET = new Set<string>(REVIEW_CHECKPOINTS)

export function getReviewCheckpoint(
  record: ReviewStateRecord,
  now = new Date(),
): ReviewCheckpoint {
  const storedCheckpoint = record.review_checkpoint ?? record.reviewCheckpoint
  if (typeof storedCheckpoint === 'string' && CHECKPOINT_SET.has(storedCheckpoint)) {
    return storedCheckpoint as ReviewCheckpoint
  }

  const notedByUser = record.noted_by_user ?? record.notedByUser
  const errorPattern = record.error_pattern ?? record.errorPattern
  const masteryLevelValue = record.mastery_level ?? record.masteryLevel
  const nextReviewAtValue = record.next_review_at ?? record.nextReviewAt

  const masteryLevel = typeof masteryLevelValue === 'number' ? masteryLevelValue : 0
  // Legacy noted_by_user records without a mastery column remain mastered, but
  // an explicit L0 must not render as the contradictory "mastered · L0/3".
  if (notedByUser === true && masteryLevelValue !== 0) return 'mastered'
  if (errorPattern?.endsWith(':stage-1')) return 'transfer'

  const nextReviewAt = nextReviewAtValue ? Date.parse(nextReviewAtValue) : Number.NaN
  if (masteryLevel > 0 && Number.isFinite(nextReviewAt) && nextReviewAt > now.getTime()) {
    return 'scheduled'
  }

  return 'correction'
}

export function reviewCheckpointToStage(checkpoint: ReviewCheckpoint): 0 | 1 | 2 {
  if (checkpoint === 'transfer') return 1
  if (checkpoint === 'mastered') return 2
  return 0
}

export function isReviewDue(record: ReviewStateRecord, now = new Date()): boolean {
  const checkpoint = getReviewCheckpoint(record, now)
  if (checkpoint === 'mastered') return false
  if (checkpoint === 'transfer') return true

  const nextReviewAtValue = record.next_review_at ?? record.nextReviewAt
  const nextReviewAt = nextReviewAtValue ? Date.parse(nextReviewAtValue) : Number.NaN
  return !Number.isFinite(nextReviewAt) || nextReviewAt <= now.getTime()
}

export function reviewCheckpointLabel(checkpoint: ReviewCheckpoint): string {
  switch (checkpoint) {
    case 'transfer':
      return '第二关'
    case 'scheduled':
      return '本轮完成'
    case 'mastered':
      return '已掌握'
    default:
      return '已记录'
  }
}

export function nextReviewIntervalDays(masteryLevel: number): number {
  if (masteryLevel >= 3) return 7
  if (masteryLevel === 2) return 3
  return 1
}

export function checkpointAfterSuccessfulReview(masteryLevel: number): ReviewCheckpoint {
  return masteryLevel >= 3 ? 'mastered' : 'scheduled'
}
