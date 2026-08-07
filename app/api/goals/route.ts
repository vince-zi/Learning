// ============================================================
// API Route: GET/POST /api/goals
// 目标系统状态入口 — 周期 / 今日承诺 / 掌握度 / 校准
//
// GET: 自动建立周期与今日承诺（无则按知识量规划）
// POST: 立即开始一个新周期（放弃当前活跃周期）
// ============================================================

import { NextResponse } from 'next/server'
import { getServerClient } from '@/lib/db/supabase-server'
import { getRequestUserId } from '@/lib/server/session-auth'
import {
  loadGoalContext,
  getOrCreateActivePeriod,
  getOrCreateTodayCommitment,
  createPeriod,
  periodMastery,
  buildSnapshot,
  completedNodeIds,
} from '@/lib/goal/goal-service'
import { daysAgo } from '@/engine/goal/date-utils'
import { getZPDCandidates } from '@/core/knowledge-graph/graph-queries'
import { englishKnowledgeGraph } from '@/core/knowledge-graph/english-graph'
import { nodeLabel } from '@/engine/goal/commitment-builder'
import { isRecommendationDecision } from '@/core/models/weakness'

export async function GET(request: Request) {
  try {
    const userId = getRequestUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'Identity required' }, { status: 401 })
    }

    const supabase = getServerClient()
    const ctx = await loadGoalContext(supabase, userId)
    const { period, created: periodCreated } = await getOrCreateActivePeriod(supabase, ctx)
    const commitment = await getOrCreateTodayCommitment(supabase, ctx, period)

    const { data: reviewRows } = await supabase
      .from('review_queue')
      .select('*')
      .eq('user_id', userId)

    // 周期进度统计（目标梯度可见）
    const periodRecords = ctx.records.filter(r => r.goalPeriodId === period.id)
    const mastery = periodMastery(ctx, period)
    const periodProgress = {
      nodesCompleted: mastery.filter(m => m.completed).length,
      targetNodes: mastery.length,
      sentencesProduced: periodRecords.reduce((s, r) => s + r.sentencesProduced, 0),
      targetSentences: period.outputGoals?.targetSentences ?? 0,
      reviewsDone: periodRecords.filter(r => r.recordType === 'review' || r.recordType === 'mixed').length,
      targetReviews: period.reviewGoals?.targetReviews ?? 0,
      daysElapsed: daysAgo(period.startDate, ctx.now) + 1,
      horizonDays: period.horizonDays,
    }

    // 需求3 数据源：待巩固错题数（未走完消灭流程）+ ZPD 下一个节点
    const { count: pendingReviewCount } = await supabase
      .from('error_records')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('noted_by_user', false)

    const zpdCandidates = getZPDCandidates(completedNodeIds(ctx.masteryRows), englishKnowledgeGraph)
    const nextNode = zpdCandidates[0] ?? null

    return NextResponse.json({
      period,
      periodCreated,
      commitment,
      mastery,
      periodProgress,
      allMastery: ctx.masteryRows,
      snapshot: buildSnapshot(ctx),
      calibration: ctx.calibration,
      dueReviews: (reviewRows || []).filter((r: any) => r.due_at <= ctx.now.toISOString()).length,
      pendingReviewCount: pendingReviewCount ?? 0,
      pendingNode: nextNode ? { nodeId: nextNode.id, label: nodeLabel(nextNode.id) } : null,
    })
  } catch (error: any) {
    console.error('[Goals GET] Error:', error)
    return NextResponse.json({ error: error.message || 'Failed to load goals' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const userId = getRequestUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'Identity required' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))

    // Recommendation choices are stored as explainable analytics events.
    // They do not change the user's goal or count a skipped suggestion as failure.
    if (body?.type === 'recommendation_decision') {
      if (!isRecommendationDecision(body.decision)) {
        return NextResponse.json({ error: 'Invalid recommendation decision' }, { status: 400 })
      }
      const relatedWeakPointIds = Array.isArray(body.relatedWeakPointIds)
        ? body.relatedWeakPointIds.filter((value: unknown): value is string => typeof value === 'string').slice(0, 20)
        : []
      const { error } = await getServerClient().from('analytics_events').insert({
        event_name: 'recommendation_decision',
        user_id: userId,
        properties: {
          decision: body.decision,
          targetSection: typeof body.targetSection === 'string' ? body.targetSection.slice(0, 40) : 'practice',
          recommendationAction: typeof body.recommendationAction === 'string' ? body.recommendationAction.slice(0, 60) : null,
          recommendationReason: typeof body.recommendationReason === 'string' ? body.recommendationReason.slice(0, 500) : null,
          relatedWeakPointIds,
          occurredAt: typeof body.occurredAt === 'string' ? body.occurredAt : new Date().toISOString(),
        },
      })
      if (error) {
        console.error('[Goals] Recommendation decision insert failed:', error.message)
        return NextResponse.json({ error: 'Unable to save recommendation decision' }, { status: 503 })
      }
      return NextResponse.json({ ok: true })
    }

    const horizonDays = body.horizonDays

    const supabase = getServerClient()
    const ctx = await loadGoalContext(supabase, userId)
    const period = await createPeriod(supabase, ctx, horizonDays)
    const commitment = await getOrCreateTodayCommitment(supabase, ctx, period)

    return NextResponse.json({ period, commitment })
  } catch (error: any) {
    console.error('[Goals POST] Error:', error)
    return NextResponse.json({ error: error.message || 'Failed to create goal period' }, { status: 500 })
  }
}
