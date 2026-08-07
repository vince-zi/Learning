// ============================================================
// Deterministic weakness reducer
//
// All mastery changes flow through this module. It never trusts a model tag
// such as [MASTERED].
// ============================================================

import type {
  ErrorType,
  HintLevel,
  WeaknessAttempt,
  WeaknessState,
} from '@/core/models/weakness'
import { normalizeErrorType } from '@/core/models/weakness'

const MAX_RECENT_ATTEMPTS = 20
const INDEPENDENT_THRESHOLD = 3
const DAY_MS = 24 * 60 * 60 * 1000

export interface LegacyErrorRecord {
  id?: string | null
  session_id?: string | null
  sessionId?: string | null
  practice_id?: string | null
  practiceId?: string | null
  knowledge_node_id?: string | null
  knowledgeNodeId?: string | null
  original_text?: string | null
  originalText?: string | null
  corrected_text?: string | null
  correctedText?: string | null
  error_type?: string | null
  errorType?: string | null
  error_pattern?: string | null
  errorPattern?: string | null
  mastery_level?: number | null
  next_review_at?: string | null
  created_at?: string | null
  createdAt?: string | null
  hint_level?: number | null
  saw_full_answer?: boolean | null
  assisted_success?: boolean | null
  independent_success?: boolean | null
  transfer_passed?: boolean | null
  weakness_key?: string | null
  occurrence_count?: number | null
  attempt_count?: number | null
  assisted_correct_count?: number | null
  independent_correct_count?: number | null
  transfer_pass_count?: number | null
  consecutive_errors?: number | null
  consecutive_independent_correct?: number | null
  average_hint_level?: number | null
  last_error_at?: string | null
  last_practiced_at?: string | null
  evidence_completeness?: 'legacy' | 'partial' | 'complete' | null
  updated_at?: string | null
}

function asHintLevel(value: number | null | undefined): HintLevel | null {
  if (value === 0 || value === 1 || value === 2 || value === 3) return value
  return null
}

function normalizeText(value: string | null | undefined): string {
  return (value || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function createWeaknessKey(input: {
  knowledgeNodeId?: string | null
  errorType: ErrorType | string | null | undefined
  errorPattern?: string | null
}): string {
  const node = normalizeText(input.knowledgeNodeId) || 'unknown-node'
  const type = normalizeText(input.errorType) || 'unknown'
  const pattern = normalizeText(input.errorPattern) || type
  return `${node}:${type}:${pattern}`
}

function isIndependentCorrect(attempt: WeaknessAttempt): boolean {
  return attempt.correct && attempt.hintLevel === 0 && !attempt.sawFullAnswer
}

function isAssistedCorrect(attempt: WeaknessAttempt): boolean {
  return attempt.correct && !isIndependentCorrect(attempt)
}

function consecutiveFromEnd<T>(items: T[], predicate: (item: T) => boolean): number {
  let count = 0
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (!predicate(items[index])) break
    count += 1
  }
  return count
}

function computeNextReviewAt(status: WeaknessState['status'], now: string): string {
  const days = status === 'mastered' ? 7 : status === 'provisional' ? 3 : status === 'learning' ? 1 : 0
  return new Date(new Date(now).getTime() + days * DAY_MS).toISOString()
}

function statusFor(input: {
  previous: WeaknessState['status']
  consecutiveErrors: number
  consecutiveIndependentCorrect: number
  transferPassCount: number
  attemptCount: number
}): WeaknessState['status'] {
  if (
    input.consecutiveIndependentCorrect >= INDEPENDENT_THRESHOLD &&
    input.transferPassCount > 0
  ) {
    return 'mastered'
  }
  if (input.consecutiveErrors >= 2) return 'weak'
  if (input.consecutiveIndependentCorrect >= INDEPENDENT_THRESHOLD) return 'provisional'
  if (input.attemptCount > 0) return 'learning'
  return input.previous
}

function masteryLevelFor(status: WeaknessState['status']): 0 | 1 | 2 | 3 {
  switch (status) {
    case 'mastered': return 3
    case 'provisional': return 2
    case 'learning': return 1
    case 'weak':
    case 'new':
    default: return 0
  }
}

function isPersistedAggregate(record: LegacyErrorRecord): boolean {
  return record.weakness_key != null
    || record.occurrence_count != null
    || record.attempt_count != null
}

function numberOrZero(value: number | null | undefined): number {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

function stateFromPersistedAggregate(record: LegacyErrorRecord): WeaknessState {
  const legacyErrorType = record.error_type ?? record.errorType ?? 'unknown'
  const errorType = normalizeErrorType(legacyErrorType)
  const errorPattern = record.error_pattern ?? record.errorPattern ?? null
  const weaknessKey = record.weakness_key ?? createWeaknessKey({
    knowledgeNodeId: record.knowledge_node_id ?? record.knowledgeNodeId,
    errorType,
    errorPattern,
  })
  const errorCount = numberOrZero(record.occurrence_count)
  const attemptCount = numberOrZero(record.attempt_count ?? record.occurrence_count)
  const assistedCorrectCount = numberOrZero(record.assisted_correct_count)
  const independentCorrectCount = numberOrZero(record.independent_correct_count)
  const transferPassCount = numberOrZero(record.transfer_pass_count)
  const consecutiveErrors = numberOrZero(record.consecutive_errors)
  const consecutiveIndependentCorrect = numberOrZero(record.consecutive_independent_correct)
  const status = statusFor({
    previous: 'new',
    consecutiveErrors,
    consecutiveIndependentCorrect,
    transferPassCount,
    attemptCount,
  })
  const evidenceCompleteness = record.evidence_completeness === 'complete' || record.evidence_completeness === 'partial'
    ? record.evidence_completeness
    : 'legacy'
  const createdAt = record.created_at ?? record.createdAt ?? null

  return {
    weaknessKey,
    knowledgeNodeId: record.knowledge_node_id ?? record.knowledgeNodeId ?? null,
    errorType,
    legacyErrorType,
    errorPattern,
    status,
    masteryLevel: masteryLevelFor(status),
    errorCount,
    attemptCount,
    assistedCorrectCount,
    independentCorrectCount,
    transferPassCount,
    consecutiveErrors,
    consecutiveIndependentCorrect,
    averageHintLevel: numberOrZero(record.average_hint_level),
    lastErrorAt: record.last_error_at ?? createdAt,
    lastPracticedAt: record.last_practiced_at ?? record.updated_at ?? createdAt,
    nextReviewAt: record.next_review_at ?? null,
    evidenceCompleteness,
    recentAttempts: [],
  }
}

function mergePersistedStates(left: WeaknessState, right: WeaknessState): WeaknessState {
  const leftTime = Date.parse(left.lastPracticedAt || '')
  const rightTime = Date.parse(right.lastPracticedAt || '')
  const latest = rightTime >= leftTime ? right : left
  const totalAttempts = left.attemptCount + right.attemptCount
  const hintedAttempts = left.attemptCount + right.attemptCount
  const weightedHintTotal = left.averageHintLevel * left.attemptCount + right.averageHintLevel * right.attemptCount
  const status = statusFor({
    previous: latest.status,
    consecutiveErrors: latest.consecutiveErrors,
    consecutiveIndependentCorrect: latest.consecutiveIndependentCorrect,
    transferPassCount: left.transferPassCount + right.transferPassCount,
    attemptCount: totalAttempts,
  })

  return {
    ...latest,
    status,
    masteryLevel: masteryLevelFor(status),
    errorCount: left.errorCount + right.errorCount,
    attemptCount: totalAttempts,
    assistedCorrectCount: left.assistedCorrectCount + right.assistedCorrectCount,
    independentCorrectCount: left.independentCorrectCount + right.independentCorrectCount,
    transferPassCount: left.transferPassCount + right.transferPassCount,
    averageHintLevel: hintedAttempts > 0 ? Math.round((weightedHintTotal / hintedAttempts) * 100) / 100 : 0,
    lastErrorAt: [left.lastErrorAt, right.lastErrorAt].filter(Boolean).sort().at(-1) || null,
    evidenceCompleteness: left.evidenceCompleteness === 'legacy' || right.evidenceCompleteness === 'legacy'
      ? 'legacy'
      : left.evidenceCompleteness === 'complete' && right.evidenceCompleteness === 'complete'
        ? 'complete'
        : 'partial',
  }
}

export function applyWeaknessAttempt(
  previous: WeaknessState | null,
  attempt: WeaknessAttempt,
): WeaknessState {
  const recentAttempts = [...(previous?.recentAttempts || []), attempt].slice(-MAX_RECENT_ATTEMPTS)
  const errorCount = (previous?.errorCount || 0) + (attempt.correct ? 0 : 1)
  const attemptCount = (previous?.attemptCount || 0) + 1
  const assistedCorrectCount = (previous?.assistedCorrectCount || 0) + (isAssistedCorrect(attempt) ? 1 : 0)
  const independentCorrectCount = (previous?.independentCorrectCount || 0) + (isIndependentCorrect(attempt) ? 1 : 0)
  const transferPassCount = (previous?.transferPassCount || 0) + (attempt.transferPassed && isIndependentCorrect(attempt) ? 1 : 0)
  const consecutiveErrors = consecutiveFromEnd(recentAttempts, item => !item.correct)
  const consecutiveIndependentCorrect = consecutiveFromEnd(recentAttempts, isIndependentCorrect)
  const hintedAttempts = recentAttempts.filter(item => item.hintLevel !== null)
  const averageHintLevel = hintedAttempts.length === 0
    ? 0
    : Math.round((hintedAttempts.reduce((sum, item) => sum + (item.hintLevel || 0), 0) / hintedAttempts.length) * 100) / 100
  const status = statusFor({
    previous: previous?.status || 'new',
    consecutiveErrors,
    consecutiveIndependentCorrect,
    transferPassCount,
    attemptCount,
  })
  const lastErrorAt = attempt.correct
    ? previous?.lastErrorAt || null
    : attempt.occurredAt

  return {
    weaknessKey: previous?.weaknessKey || createWeaknessKey({
      knowledgeNodeId: attempt.knowledgeNodeId,
      errorType: attempt.errorType,
      errorPattern: attempt.errorPattern,
    }),
    knowledgeNodeId: attempt.knowledgeNodeId ?? previous?.knowledgeNodeId ?? null,
    errorType: attempt.errorType,
    legacyErrorType: attempt.legacyErrorType ?? previous?.legacyErrorType ?? null,
    errorPattern: attempt.errorPattern ?? previous?.errorPattern ?? null,
    status,
    masteryLevel: masteryLevelFor(status),
    errorCount,
    attemptCount,
    assistedCorrectCount,
    independentCorrectCount,
    transferPassCount,
    consecutiveErrors,
    consecutiveIndependentCorrect,
    averageHintLevel,
    lastErrorAt,
    lastPracticedAt: attempt.occurredAt,
    nextReviewAt: computeNextReviewAt(status, attempt.occurredAt),
    evidenceCompleteness: 'complete',
    recentAttempts,
  }
}

export function attemptFromLegacyError(record: LegacyErrorRecord): WeaknessAttempt {
  const legacyType = record.error_type ?? record.errorType ?? 'unknown'
  const hintLevel = asHintLevel(record.hint_level)
  const correct = record.independent_success === true || record.assisted_success === true
  const sawFullAnswer = record.saw_full_answer === true
  return {
    id: record.id ?? undefined,
    sessionId: record.session_id ?? record.sessionId ?? null,
    practiceId: record.practice_id ?? record.practiceId ?? null,
    knowledgeNodeId: record.knowledge_node_id ?? record.knowledgeNodeId ?? null,
    errorType: normalizeErrorType(legacyType),
    legacyErrorType: legacyType,
    errorPattern: record.error_pattern ?? record.errorPattern ?? null,
    userAnswer: record.original_text ?? record.originalText ?? '',
    targetAnswer: record.corrected_text ?? record.correctedText ?? null,
    correct,
    hintLevel,
    sawFullAnswer,
    assistedSuccess: record.assisted_success === true || (correct && (hintLevel !== null || sawFullAnswer)),
    independentSuccess: record.independent_success === true && !sawFullAnswer && hintLevel === 0,
    transferPassed: record.transfer_passed === true,
    occurredAt: record.created_at ?? record.createdAt ?? new Date(0).toISOString(),
  }
}

export function summarizeLegacyErrors(records: LegacyErrorRecord[]): WeaknessState[] {
  const states = new Map<string, WeaknessState>()
  const orderedRecords = [...records].sort((left, right) => {
    const leftTime = Date.parse(left.created_at ?? left.createdAt ?? '')
    const rightTime = Date.parse(right.created_at ?? right.createdAt ?? '')
    if (!Number.isFinite(leftTime) && !Number.isFinite(rightTime)) return 0
    if (!Number.isFinite(leftTime)) return -1
    if (!Number.isFinite(rightTime)) return 1
    return leftTime - rightTime
  })
  for (const record of orderedRecords) {
    if (isPersistedAggregate(record)) {
      const snapshot = stateFromPersistedAggregate(record)
      const existing = states.get(snapshot.weaknessKey)
      states.set(snapshot.weaknessKey, existing ? mergePersistedStates(existing, snapshot) : snapshot)
      continue
    }
    const attempt = attemptFromLegacyError(record)
    const key = createWeaknessKey({
      knowledgeNodeId: attempt.knowledgeNodeId,
      errorType: attempt.errorType,
      errorPattern: attempt.errorPattern,
    })
    const existing = states.get(key)
    const next = applyWeaknessAttempt(existing ?? null, attempt)
    // Historical rows do not contain reliable hint/transfer evidence. Keep
    // their counts useful for recommendations, but never treat them as proof.
    states.set(key, { ...next, evidenceCompleteness: 'legacy' })
  }
  return [...states.values()].sort((left, right) => {
    if (right.errorCount !== left.errorCount) return right.errorCount - left.errorCount
    return (right.lastErrorAt || '').localeCompare(left.lastErrorAt || '')
  })
}

export function isWeaknessReviewDue(state: WeaknessState, now = new Date()): boolean {
  if (state.status === 'mastered') return false
  if (!state.nextReviewAt) return true
  return new Date(state.nextReviewAt).getTime() <= now.getTime()
}
