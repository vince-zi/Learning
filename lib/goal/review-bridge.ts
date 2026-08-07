// ============================================================
// Review → Goal bridge
// 错题完整复习通过后，把进度写入目标系统的节点掌握度和复习队列。
// ============================================================

export const REVIEW_NODE_MASTERY_DELTA = 0.1

export interface ReviewGoalProgress {
  node_id: string
  mastery: number
  reviews_completed: number
  status: 'explored' | 'next' | 'locked'
  queue_interval_days: number
  queue_repetitions: number
  queue_due_at: string
}

interface SupabaseRpcClient {
  // Supabase 的 rpc 返回可 await 的 Postgrest builder，而测试替身通常直接返回 Promise。
  rpc: (functionName: string, args: Record<string, unknown>) => any
}

export async function recordCompletedReview(
  supabase: SupabaseRpcClient,
  params: { userId: string; nodeId: string; now?: Date },
): Promise<ReviewGoalProgress> {
  if (!params.userId || !params.nodeId) {
    throw new Error('userId and nodeId are required to record review progress')
  }

  const { data, error } = await supabase.rpc('record_review_goal_progress', {
    p_user_id: params.userId,
    p_node_id: params.nodeId,
    p_mastery_delta: REVIEW_NODE_MASTERY_DELTA,
    p_now: (params.now ?? new Date()).toISOString(),
  })

  if (error) {
    throw new Error(`Failed to record review goal progress: ${error.message || 'unknown database error'}`)
  }

  if (!data) {
    throw new Error('Failed to record review goal progress: database returned no progress')
  }

  return data
}
