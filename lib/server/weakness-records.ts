import { v4 as uuidv4 } from 'uuid'
import type { SupabaseClient } from '@supabase/supabase-js'
import { applyWeaknessAttempt, createWeaknessKey } from '@/engine/learning/weakness-reducer'
import { normalizeErrorType } from '@/core/models/weakness'
import type { HintLevel } from '@/core/models/weakness'

export interface WeaknessRecordInput {
  userId: string
  recordId?: string | null
  sessionId?: string | null
  practiceId?: string | null
  knowledgeNodeId?: string | null
  originalText: string
  correctedText?: string | null
  errorType?: string | null
  errorPattern?: string | null
  severity?: string | null
  explanation?: string | null
  reviewScenario?: string | null
  reviewChallenge?: unknown
  hintLevel?: HintLevel | null
  sawFullAnswer?: boolean
  assistedSuccess?: boolean
  independentSuccess?: boolean
  transferPassed?: boolean
  operationId?: string
}

function isSchemaError(error: unknown): boolean {
  const message = String((error as { message?: unknown } | null)?.message || '').toLowerCase()
  return message.includes('column') || message.includes('schema cache')
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function buildAttempt(input: WeaknessRecordInput, now: string) {
  const legacyErrorType = input.errorType || 'unknown'
  const errorType = normalizeErrorType(legacyErrorType)
  const correct = input.assistedSuccess === true || input.independentSuccess === true
  return {
    sessionId: input.sessionId ?? null,
    practiceId: input.practiceId ?? null,
    knowledgeNodeId: input.knowledgeNodeId ?? null,
    errorType,
    legacyErrorType,
    errorPattern: input.errorPattern ?? legacyErrorType,
    userAnswer: input.originalText,
    targetAnswer: input.correctedText ?? null,
    correct,
    hintLevel: input.hintLevel ?? null,
    sawFullAnswer: input.sawFullAnswer === true,
    assistedSuccess: input.assistedSuccess === true,
    independentSuccess: input.independentSuccess === true && input.hintLevel === 0 && input.sawFullAnswer !== true,
    transferPassed: input.transferPassed === true,
    occurredAt: now,
  } as const
}

function baseInsert(input: WeaknessRecordInput, now: string) {
  const legacyErrorType = input.errorType || 'unknown'
  const errorType = normalizeErrorType(legacyErrorType)
  const weaknessKey = createWeaknessKey({
    knowledgeNodeId: input.knowledgeNodeId,
    errorType,
    errorPattern: input.errorPattern ?? legacyErrorType,
  })
  const hasEvidence = input.hintLevel !== null
    || input.sawFullAnswer === true
    || input.assistedSuccess === true
    || input.independentSuccess === true
    || input.transferPassed === true
  const evidenceCompleteness = hasEvidence ? 'complete' : 'partial'
  return {
    id: uuidv4(),
    user_id: input.userId,
    session_id: input.sessionId ?? null,
    original_text: input.originalText,
    corrected_text: input.correctedText ?? null,
    error_type: legacyErrorType,
    error_pattern: input.errorPattern ?? legacyErrorType,
    severity: input.severity ?? 'minor',
    explanation: input.explanation ?? null,
    review_scenario: input.reviewScenario ?? null,
    review_challenge: input.reviewChallenge ?? null,
    review_checkpoint: 'correction',
    review_goal_sync_pending: false,
    weakness_key: weaknessKey,
    knowledge_node_id: input.knowledgeNodeId ?? null,
    error_category: errorType,
    hint_level: input.hintLevel ?? null,
    saw_full_answer: input.sawFullAnswer === true,
    assisted_success: input.assistedSuccess === true,
    independent_success: input.independentSuccess === true && input.hintLevel === 0 && input.sawFullAnswer !== true,
    transfer_passed: input.transferPassed === true,
    occurrence_count: 1,
    attempt_count: 1,
    assisted_correct_count: input.assistedSuccess === true ? 1 : 0,
    independent_correct_count: input.independentSuccess === true && input.hintLevel === 0 && input.sawFullAnswer !== true ? 1 : 0,
    transfer_pass_count: input.transferPassed === true ? 1 : 0,
    consecutive_errors: input.independentSuccess === true || input.assistedSuccess === true ? 0 : 1,
    consecutive_independent_correct: input.independentSuccess === true && input.hintLevel === 0 && input.sawFullAnswer !== true ? 1 : 0,
    average_hint_level: input.hintLevel ?? 0,
    last_practiced_at: now,
    last_error_at: now,
    evidence_completeness: evidenceCompleteness,
    operation_id: input.operationId ?? uuidv4(),
    updated_at: now,
  }
}

/**
 * Merge a new error into the existing knowledge-point record when the v2
 * columns are available. If the migration has not been applied yet, fall
 * back to the legacy insert without pretending the merge succeeded.
 */
export async function upsertWeaknessRecord(supabase: SupabaseClient, input: WeaknessRecordInput) {
  const now = new Date().toISOString()
  const insert = baseInsert(input, now)

  const existingByOperation = await supabase
    .from('error_records')
    .select('id, occurrence_count, updated_at, noted_by_user, mastery_level')
    .eq('user_id', input.userId)
    .eq('operation_id', insert.operation_id)
    .limit(1)

  if (existingByOperation.error && isSchemaError(existingByOperation.error)) {
    if (input.recordId) {
      // Review outcomes must not create a duplicate legacy row when the
      // additive evidence migration has not reached this environment yet.
      return { data: null, error: null, merged: false, migrated: false }
    }
    const legacy = await supabase
      .from('error_records')
      .insert({
        user_id: input.userId,
        session_id: input.sessionId ?? null,
        original_text: input.originalText,
        corrected_text: input.correctedText ?? null,
        error_type: input.errorType || 'unknown',
        error_pattern: input.errorPattern ?? input.errorType ?? 'unknown',
        severity: input.severity ?? 'minor',
        explanation: input.explanation ?? null,
        review_scenario: input.reviewScenario ?? null,
        review_challenge: input.reviewChallenge ?? null,
        review_checkpoint: 'correction',
        review_goal_sync_pending: false,
      })
      .select()
    return { data: legacy.data?.[0] ?? null, error: legacy.error, merged: false, migrated: false }
  }
  if (existingByOperation.error) {
    return { data: null, error: existingByOperation.error, merged: false, migrated: true }
  }
  if (existingByOperation.data?.[0]) {
    return { data: existingByOperation.data[0], error: null, merged: true, migrated: true }
  }

  const existing = input.recordId
    ? await supabase
      .from('error_records')
      .select('*')
      .eq('user_id', input.userId)
      .eq('id', input.recordId)
      .limit(1)
    : await supabase
      .from('error_records')
      .select('*')
      .eq('user_id', input.userId)
      .eq('weakness_key', insert.weakness_key)
      .order('updated_at', { ascending: false })
      .limit(1)

  if (existing.error) {
    return { data: null, error: existing.error, merged: false, migrated: true }
  }

  const current = existing.data?.[0] as Record<string, unknown> | undefined
  if (!current) {
    const created = await supabase.from('error_records').insert(insert).select()
    return { data: created.data?.[0] ?? null, error: created.error, merged: false, migrated: true }
  }

  const previousState = {
    weaknessKey: insert.weakness_key,
    knowledgeNodeId: (current.knowledge_node_id as string | null) ?? insert.knowledge_node_id,
    errorType: normalizeErrorType(current.error_category || current.error_type),
    legacyErrorType: (current.error_type as string | null) ?? null,
    errorPattern: (current.error_pattern as string | null) ?? null,
    status: (Number(current.mastery_level) >= 3 ? 'mastered' : Number(current.mastery_level) >= 2 ? 'provisional' : 'learning') as 'learning' | 'provisional' | 'mastered',
    masteryLevel: Math.max(0, Math.min(3, Number(current.mastery_level) || 0)) as 0 | 1 | 2 | 3,
    errorCount: Math.max(0, Number(current.occurrence_count) || 0),
    attemptCount: Math.max(0, Number(current.attempt_count) || Number(current.occurrence_count) || 0),
    assistedCorrectCount: Math.max(0, Number(current.assisted_correct_count) || (current.assisted_success === true ? 1 : 0)),
    independentCorrectCount: Math.max(0, Number(current.independent_correct_count) || (current.independent_success === true ? 1 : 0)),
    transferPassCount: Math.max(0, Number(current.transfer_pass_count) || (current.transfer_passed === true ? 1 : 0)),
    consecutiveErrors: Math.max(0, Number(current.consecutive_errors) || 0),
    consecutiveIndependentCorrect: Math.max(0, Number(current.consecutive_independent_correct) || (current.independent_success === true ? 1 : 0)),
    averageHintLevel: Number(current.average_hint_level ?? current.hint_level) || 0,
    lastErrorAt: (current.last_error_at as string | null) ?? (current.created_at as string | null) ?? null,
    lastPracticedAt: (current.updated_at as string | null) ?? null,
    nextReviewAt: (current.next_review_at as string | null) ?? null,
    evidenceCompleteness: 'partial' as const,
    recentAttempts: [],
  }
  const nextState = applyWeaknessAttempt(previousState, buildAttempt(input, now))
  const repeatedErrorUpdate = {
    original_text: input.originalText,
    corrected_text: input.correctedText ?? current.corrected_text ?? null,
    error_type: input.errorType || current.error_type || 'unknown',
    error_pattern: input.errorPattern ?? current.error_pattern ?? 'unknown',
    severity: input.severity ?? current.severity ?? 'minor',
    explanation: input.explanation ?? current.explanation ?? null,
    review_scenario: input.reviewScenario ?? current.review_scenario ?? null,
    review_challenge: input.reviewChallenge ?? current.review_challenge ?? null,
    noted_by_user: nextState.status === 'mastered' ? true : false,
    mastery_level: nextState.masteryLevel,
    next_review_at: nextState.nextReviewAt,
    last_reviewed_at: now,
    review_checkpoint: nextState.status === 'mastered' ? 'mastered' : 'correction',
    weakness_key: insert.weakness_key,
    knowledge_node_id: input.knowledgeNodeId ?? current.knowledge_node_id ?? null,
    error_category: nextState.errorType,
    hint_level: input.hintLevel ?? null,
    saw_full_answer: input.sawFullAnswer === true,
    assisted_success: input.assistedSuccess === true,
    independent_success: input.independentSuccess === true && input.hintLevel === 0 && input.sawFullAnswer !== true,
    transfer_passed: input.transferPassed === true,
    occurrence_count: nextState.errorCount,
    attempt_count: nextState.attemptCount,
    assisted_correct_count: nextState.assistedCorrectCount,
    independent_correct_count: nextState.independentCorrectCount,
    transfer_pass_count: nextState.transferPassCount,
    consecutive_errors: nextState.consecutiveErrors,
    consecutive_independent_correct: nextState.consecutiveIndependentCorrect,
    average_hint_level: nextState.averageHintLevel,
    last_practiced_at: now,
    last_error_at: input.originalText ? now : current.last_error_at,
    evidence_completeness: insert.evidence_completeness,
    operation_id: insert.operation_id,
    updated_at: now,
  }
  const updated = await supabase
    .from('error_records')
    .update(repeatedErrorUpdate)
    .eq('id', current.id)
    .eq('user_id', input.userId)
    .select()
  return { data: updated.data?.[0] ?? null, error: updated.error, merged: true, migrated: true }
}

export function recordInputFromDiagnosis(input: {
  userId: string
  sessionId: string
  knowledgeNodeId?: string | null
  originalText: string
  correctedText?: string | null
  errorType: string
  errorPattern?: string | null
  severity?: string | null
  explanation?: string | null
  reviewScenario?: string | null
  reviewChallenge?: unknown
  operationId?: string
}): WeaknessRecordInput {
  return {
    ...input,
    assistedSuccess: false,
    independentSuccess: false,
    sawFullAnswer: false,
    transferPassed: false,
  }
}

export function getInsertedRecordId(result: { data?: unknown }) {
  const row = Array.isArray(result.data) ? result.data[0] : result.data
  return asRecord(row).id as string | undefined
}
