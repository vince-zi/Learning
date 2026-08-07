// ============================================================
// API Route: PATCH /api/goals/:id
// 目标周期生命周期 — 完成 / 放弃
// ============================================================

import { NextResponse } from 'next/server'
import { getServerClient } from '@/lib/db/supabase-server'
import { getRequestUserId } from '@/lib/server/session-auth'

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const userId = getRequestUserId(request)
    if (!userId) {
      return NextResponse.json({ error: 'Identity required' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const action: string = body.action
    if (action !== 'complete' && action !== 'abandon') {
      return NextResponse.json({ error: 'action must be complete or abandon' }, { status: 400 })
    }

    const supabase = getServerClient()
    const { data: existing } = await supabase
      .from('goal_periods')
      .select('*')
      .eq('id', id)
      .eq('user_id', userId)
      .maybeSingle()

    if (!existing) {
      return NextResponse.json({ error: 'Goal period not found' }, { status: 404 })
    }

    await supabase
      .from('goal_periods')
      .update({ status: action, completed_at: new Date().toISOString() })
      .eq('id', id)

    return NextResponse.json({ success: true, status: action })
  } catch (error: any) {
    console.error('[Goal PATCH] Error:', error)
    return NextResponse.json({ error: error.message || 'Failed to update goal period' }, { status: 500 })
  }
}
