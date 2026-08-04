import { describe, expect, it, vi } from 'vitest'
import {
  recordCompletedReview,
  REVIEW_NODE_MASTERY_DELTA,
} from '@/lib/goal/review-bridge'

const NOW = new Date('2026-08-02T10:00:00.000Z')

describe('recordCompletedReview', () => {
  it('调用原子 RPC，并传入固定的节点掌握度增量', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        node_id: 'self-intro',
        mastery: 0.1,
        reviews_completed: 1,
        status: 'next',
        queue_interval_days: 1,
        queue_repetitions: 0,
        queue_due_at: '2026-08-03T10:00:00.000Z',
      },
      error: null,
    })

    const result = await recordCompletedReview(
      { rpc },
      { userId: 'u1', nodeId: 'self-intro', now: NOW },
    )

    expect(rpc).toHaveBeenCalledWith('record_review_goal_progress', {
      p_user_id: 'u1',
      p_node_id: 'self-intro',
      p_mastery_delta: REVIEW_NODE_MASTERY_DELTA,
      p_now: NOW.toISOString(),
    })
    expect(result.mastery).toBe(0.1)
  })

  it('RPC 失败时向上抛出，避免静默丢失目标进度', async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { message: 'function is not deployed' },
    })

    await expect(
      recordCompletedReview({ rpc }, { userId: 'u1', nodeId: 'self-intro', now: NOW }),
    ).rejects.toThrow('function is not deployed')
  })

  it('缺少用户或节点时不调用数据库', async () => {
    const rpc = vi.fn()

    await expect(recordCompletedReview({ rpc }, { userId: '', nodeId: 'self-intro' })).rejects.toThrow(
      'userId and nodeId are required',
    )
    expect(rpc).not.toHaveBeenCalled()
  })
})
