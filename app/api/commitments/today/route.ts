// ============================================================
// API Route: GET/POST /api/commitments/today
// 今日承诺 — 获取 / 完成
//
// POST 完成时：服务端从会话消息重算验收（结构检验 + 本地诊断），
// 不信任客户端自报分数；更新掌握度 → 复习队列 → 会话记录。
// ============================================================

import { NextResponse } from 'next/server'
import { getServerClient } from '@/lib/db/supabase-server'
import { getRequestUserId } from '@/lib/server/session-auth'
import {
  loadGoalContext,
  getOrCreateActivePeriod,
  getOrCreateTodayCommitment,
  completeTodayCommitment,
  GoalValidationError,
} from '@/lib/goal/goal-service'

export async function GET(request: Request) {
  try {
    const userId = getRequestUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'Identity required' }, { status: 401 })
    }

    const supabase = getServerClient()
    const ctx = await loadGoalContext(supabase, userId)
    const { period } = await getOrCreateActivePeriod(supabase, ctx)
    const commitment = await getOrCreateTodayCommitment(supabase, ctx, period)

    return NextResponse.json({ period, commitment })
  } catch (error: any) {
    console.error('[Commitment GET] Error:', error)
    return NextResponse.json({ error: error.message || 'Failed to load commitment' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const userId = getRequestUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'Identity required' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const supabase = getServerClient()
    const result = await completeTodayCommitment(supabase, userId, {
      sessionId: body.sessionId,
      userText: body.userText,
      actualMinutes: body.actualMinutes,
      nodeId: body.nodeId,
    })

    return NextResponse.json({ success: true, ...result })
  } catch (error: any) {
    console.error('[Commitment POST] Error:', error)
    if (error instanceof GoalValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return NextResponse.json({ error: error.message || 'Failed to complete commitment' }, { status: 500 })
  }
}
