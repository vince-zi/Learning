// ============================================================
// API Route: GET /api/bootstrap
// 首页合并初始化接口 — 一次返回 identity、待复习数量、上次会话摘要
// 不返回全量课程/单词数据，只返回首页需要的摘要信息
// ============================================================

import { NextResponse } from 'next/server'
import { getServerClient } from '@/lib/db/supabase-server'
import {
  readAnonymousIdentity,
  ensureAnonymousIdentity,
  attachAnonymousIdentityCookie,
} from '@/lib/server/anonymous-identity'
import { getZPDCandidates } from '@/core/knowledge-graph/graph-queries'
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph'
import { nodeLabel } from '@/engine/goal/commitment-builder'
import {
  generateRecommendations,
  buildRecommendationInput,
} from '@/engine/learning/recommendation-engine'
import { isWeaknessReviewDue, summarizeLegacyErrors } from '@/engine/learning/weakness-reducer'
import type { LegacyErrorRecord } from '@/engine/learning/weakness-reducer'
import type { WeaknessState } from '@/core/models/weakness'

function isSchemaError(error: unknown): boolean {
  const message = String((error as { message?: unknown } | null)?.message || '').toLowerCase()
  return message.includes('column') || message.includes('schema cache')
}

async function loadWeaknessRecords(supabase: ReturnType<typeof getServerClient>, userId: string): Promise<LegacyErrorRecord[]> {
  const v2Fields = [
    'id',
    'session_id',
    'weakness_key',
    'knowledge_node_id',
    'original_text',
    'corrected_text',
    'error_type',
    'error_pattern',
    'mastery_level',
    'next_review_at',
    'created_at',
    'hint_level',
    'saw_full_answer',
    'assisted_success',
    'independent_success',
    'transfer_passed',
    'occurrence_count',
    'attempt_count',
    'assisted_correct_count',
    'independent_correct_count',
    'transfer_pass_count',
    'consecutive_errors',
    'consecutive_independent_correct',
    'average_hint_level',
    'last_error_at',
    'last_practiced_at',
    'evidence_completeness',
    'updated_at',
  ].join(', ')
  const legacyFields = [
    'id',
    'session_id',
    'original_text',
    'corrected_text',
    'error_type',
    'error_pattern',
    'mastery_level',
    'next_review_at',
    'created_at',
  ].join(', ')

  let result = await supabase
    .from('error_records')
    .select(v2Fields)
    .eq('user_id', userId)
    .eq('noted_by_user', false)
    .order('created_at', { ascending: false })
    .limit(200)

  if (result.error && isSchemaError(result.error)) {
    result = await supabase
      .from('error_records')
      .select(legacyFields)
      .eq('user_id', userId)
      .eq('noted_by_user', false)
      .order('created_at', { ascending: false })
      .limit(200)
  }

  if (result.error) {
    console.warn('[Bootstrap] Could not load weakness records:', result.error.message)
    return []
  }

  const records = (result.data ?? []) as LegacyErrorRecord[]
  const missingNodeRecords = records.filter(record => !record.knowledge_node_id && record.session_id)
  const sessionIds = [...new Set(missingNodeRecords.map(record => record.session_id).filter((id): id is string => Boolean(id)))]
  if (sessionIds.length === 0) return records

  const sessions = await supabase
    .from('learning_sessions')
    .select('id, current_knowledge_node_id')
    .eq('user_id', userId)
    .in('id', sessionIds)
  if (sessions.error) return records

  const nodeBySession = new Map<string, string | null>(
    (sessions.data ?? []).map((row: { id: string; current_knowledge_node_id?: string | null }) => [row.id, row.current_knowledge_node_id ?? null]),
  )
  return records.map(record => ({
    ...record,
    knowledge_node_id: record.knowledge_node_id ?? nodeBySession.get(record.session_id ?? '') ?? null,
  }))
}

function weaknessLabel(state: WeaknessState): string {
  if (state.knowledgeNodeId) return nodeLabel(state.knowledgeNodeId)
  return state.errorPattern || state.legacyErrorType || state.errorType
}

function toRecommendationData(states: WeaknessState[]) {
  const weakPoints = states
    .filter(state => state.status !== 'mastered')
    .map(state => ({
      id: state.weaknessKey,
      label: weaknessLabel(state),
      errorPattern: state.errorPattern || state.legacyErrorType || state.errorType,
      masteryLevel: state.masteryLevel,
      lastErrorAt: state.lastErrorAt || state.lastPracticedAt || new Date(0).toISOString(),
      errorCount: state.errorCount,
      reviewDue: isWeaknessReviewDue(state),
    }))
  const dueReviews = weakPoints
    .filter(item => item.reviewDue)
    .map(item => {
      const state = states.find(candidate => candidate.weaknessKey === item.id)
      return {
        id: item.id,
        label: item.label,
        masteryLevel: item.masteryLevel,
        nextReviewAt: state?.nextReviewAt ?? null,
        isDue: true,
        checkpoint: state?.status === 'provisional' ? 'scheduled' : 'correction',
      }
    })
  return { weakPoints, dueReviews }
}

function completedNodeIds(masteryRows: Array<{ knowledge_node_id?: string; mastery?: number | null }>): Set<string> {
  return new Set(
    masteryRows
      .filter(row => (row.mastery ?? 0) >= 1)
      .map(row => row.knowledge_node_id)
      .filter((id): id is string => typeof id === 'string'),
  )
}

export async function GET(request: Request) {
  try {
    const existing = readAnonymousIdentity(request)
    const identity = existing || ensureAnonymousIdentity(request)
    const userId = identity.userId

    const supabase = getServerClient()

    // 1. Ensure user record exists (same as /api/identity)
    if (!existing) {
      const { error: userError } = await supabase
        .from('users')
        .upsert(
          {
            id: userId,
            is_anonymous: true,
            last_active_at: new Date().toISOString(),
          },
          { onConflict: 'id' },
        )

      if (userError) {
        console.error('[Bootstrap] User upsert failed:', userError.message)
        // Don't fail the whole request — the user may still have a valid cookie
      }
    }

    // 2. Parallel queries for summary data
    const [
      weaknessRecords,
      lastSessionResult,
      masteryResult,
      completedSessionCountResult,
      profileResult,
    ] = await Promise.all([
      // Load active records and aggregate them by knowledge point locally.
      // This keeps legacy rows useful even before the additive v2 columns are deployed.
      loadWeaknessRecords(supabase, userId),

      // Last incomplete session for quick resume
      supabase
        .from('learning_sessions')
        .select('id, theme, module, started_at')
        .eq('user_id', userId)
        .eq('status', 'started')
        .order('started_at', { ascending: false })
        .limit(1),

      // Mastery rows (for ZPD calculation)
      supabase
        .from('learning_sessions')
        .select('current_knowledge_node_id, completed_at')
        .eq('user_id', userId)
        .eq('status', 'completed')
        .order('completed_at', { ascending: false })
        .limit(50),

      // Completed session count (for recommendation engine)
      supabase
        .from('learning_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('status', 'completed'),

      // Learner profile (for CEFR level)
      supabase
        .from('english_learner_profiles')
        .select('cefr_level, sentences_produced')
        .eq('user_id', userId)
        .maybeSingle(),
    ])

    const weaknessStates = summarizeLegacyErrors(weaknessRecords)
    const { weakPoints, dueReviews } = toRecommendationData(weaknessStates)
    const pendingReviewCount = weakPoints.length
    const dueReviewCount = dueReviews.length

    // Last session
    const lastSession = lastSessionResult.data?.[0] ?? null

    // ZPD next node
    const completedNodes = completedNodeIds(
      (masteryResult.data ?? []).map(row => ({
        knowledge_node_id: row.current_knowledge_node_id,
        mastery: 1,
      })),
    )
    const zpdCandidates = getZPDCandidates([...completedNodes], englishKnowledgeGraph)
    const nextNode = zpdCandidates[0] ?? null

    // 3. Compute recommendation
    const totalCompletedSessions = completedSessionCountResult.count ?? 0
    const cefrLevel = profileResult.data?.cefr_level ?? null
    const isNewUser = totalCompletedSessions === 0 && weaknessStates.length === 0

    // Hours since last completed session
    const lastCompletedSession = masteryResult.data?.[0]
    const hoursSinceLastSession = lastCompletedSession?.completed_at
      ? Math.round((Date.now() - new Date(lastCompletedSession.completed_at).getTime()) / 3600000)
      : null

    const recInput = buildRecommendationInput({
      isNewUser,
      hasActiveSession: !!lastSession,
      activeSession: lastSession
        ? { sessionId: lastSession.id, theme: lastSession.theme, startedAt: lastSession.started_at, messageCount: 0, status: 'in_progress' }
        : null,
      weakPoints,
      dueReviews: pendingReviewCount > 0
        ? [{ id: 'pending', label: '待复习', masteryLevel: 0 as const, nextReviewAt: null, isDue: true, checkpoint: 'correction' }]
        : [],
      hasActiveGoal: pendingReviewCount > 0 || (masteryResult.data?.length ?? 0) > 0,
      totalCompletedSessions,
      hoursSinceLastSession,
      cefrLevel,
    })
    // Replace the legacy placeholder input with the real aggregated evidence.
    recInput.weakPoints = weakPoints
    recInput.dueReviews = dueReviews
    recInput.hasActiveGoal = weaknessStates.length > 0 || (masteryResult.data?.length ?? 0) > 0
    const recResult = generateRecommendations(recInput)

    const response = NextResponse.json({
      userId,
      pendingReviewCount,
      dueReviewCount,
      weakPoints,
      dueReviews,
      pendingNode: nextNode ? { nodeId: nextNode.id, label: nodeLabel(nextNode.id) } : null,
      lastSession: lastSession
        ? {
            id: lastSession.id,
            theme: lastSession.theme,
            module: lastSession.module,
          }
        : null,
      hasActiveGoal: weaknessStates.length > 0 || (masteryResult.data?.length ?? 0) > 0,
      totalCompletedSessions,
      cefrLevel,
      recommendation: {
        action: recResult.primary.action,
        title: recResult.primary.title,
        description: recResult.primary.description,
        reason: recResult.primary.reason,
        targetSection: recResult.primary.targetSection,
        priority: recResult.primary.priority,
        relatedWeakPointIds: recResult.primary.relatedWeakPointIds ?? [],
        alternatives: recResult.alternatives,
        summary: recResult.summary,
      },
    })

    return attachAnonymousIdentityCookie(response, identity)
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to load bootstrap data';
    console.error('[Bootstrap] Error:', message)
    return NextResponse.json(
      { error: message },
      { status: 500 },
    )
  }
}
