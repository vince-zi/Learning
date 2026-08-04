'use client'

// ============================================================
// Today Commitment Card — 今日承诺卡
//
// 每天只有一条承诺。卡片展示：
// - 今日任务（复习预热 / 新知会话 / 开口产出）+ 分钟配额
// - 周期目标进度（目标梯度可见）
// - 会话进行中时提供"完成今日承诺"（服务端重算验收）
// ============================================================

import { useCallback, useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { CheckCircle2, Loader2, Mic, RefreshCw, Sparkles, Target } from 'lucide-react'
import { ensureUserIdentity } from '@/lib/user-id'

const TASK_ICONS: Record<string, any> = {
  review: RefreshCw,
  new_questions: Sparkles,
  output: Mic,
  practice: Target,
}

const TASK_TONE: Record<string, string> = {
  review: 'text-[#00E5FF]',
  new_questions: 'text-brand-accent',
  output: 'text-[#C9A15D]',
  practice: 'text-[#00E5FF]',
}

interface TaskItem {
  type: string
  nodeId: string
  title: string
  description: string
  prompt?: string
  expectedMinutes: number
}

interface Commitment {
  id: string
  date: string
  quotaMinutes: number
  status: string
  adjustReason: string
  tasks: TaskItem[]
}

interface GoalPayload {
  period: any
  commitment: Commitment | null
  mastery: { nodeId: string; mastery: number; targetMastery: number; completed: boolean }[]
  periodProgress: {
    nodesCompleted: number
    targetNodes: number
    sentencesProduced: number
    targetSentences: number
    reviewsDone: number
    targetReviews: number
    daysElapsed: number
    horizonDays: number
  } | null
  calibration: { quotaMultiplier: number; speedFactor: number; weekendFactor: number } | null
  dueReviews: number
}

export function TodayCommitmentCard({
  sessionId,
  compact = false,
  canComplete = true,
}: {
  sessionId?: string | null
  compact?: boolean
  /** 会话中是否已有用户产出（没有时禁用"完成今日"） */
  canComplete?: boolean
}) {
  const [data, setData] = useState<GoalPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [completing, setCompleting] = useState(false)
  const [completeResult, setCompleteResult] = useState<{
    mastery: number
    completedNode: boolean
    delta?: number
  } | null>(null)

  const load = useCallback(async () => {
    await ensureUserIdentity()
    try {
      const res = await fetch('/api/goals')
      if (!res.ok) throw new Error('加载失败')
      const json = await res.json()
      setData(json)
      setError(null)
    } catch (e: any) {
      setError(e.message || '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleComplete = async () => {
    if (!sessionId || completing) return
    setCompleting(true)
    try {
      const res = await fetch('/api/commitments/today', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || '记录失败')
      setCompleteResult({
        mastery: json.mastery,
        completedNode: json.completedNode,
        delta: json.record?.masteryDelta,
      })
      setData(prev => prev ? { ...prev, commitment: json.commitment } : prev)
    } catch (e: any) {
      setError(e.message || '记录失败')
    } finally {
      setCompleting(false)
    }
  }

  const commitment = data?.commitment
  const isCompleted = commitment?.status === 'completed' || !!completeResult
  const progress = data?.periodProgress

  if (loading) {
    return compact ? null : (
      <div className="w-full max-w-sm mx-auto flex items-center justify-center gap-2 py-3 text-text-secondary/50">
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span className="text-[11px] font-mono tracking-wider">今日任务加载中...</span>
      </div>
    )
  }

  if (error && !data) {
    return compact ? null : (
      <div className="w-full max-w-sm mx-auto text-center py-3 text-[11px] text-text-secondary/50">
        {error}（目标系统暂不可用，不影响对话）
      </div>
    )
  }

  if (!commitment) return null

  // ---- 紧凑模式：会话进行中的完成条 ----
  if (compact) {
    return (
      <div className="mb-2">
        <div className="flex items-center justify-between gap-3 px-4 py-2 bg-[#0e0e0e]/90 backdrop-blur-xl border border-white/10 rounded-full">
          <div className="flex items-center gap-2 min-w-0">
            <Target className="w-3.5 h-3.5 text-brand-accent shrink-0" />
            <span className="text-[11px] text-text-secondary truncate">
              今天聊
              <span className="text-brand-accent font-semibold mx-1">{data?.period?.dailyQuota?.units ?? 1} 次</span>
              就够啦
            </span>
          </div>
          {isCompleted ? (
            <span className="flex items-center gap-1 text-[10px] font-mono text-brand-accent shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" /> 今天聊得不错
            </span>
          ) : (
            <button
              onClick={handleComplete}
              disabled={completing || !canComplete}
              className="shrink-0 px-3 py-1 rounded-full bg-brand-accent/15 border border-brand-accent/30 text-brand-accent text-[10px] font-semibold tracking-wider hover:bg-brand-accent/25 transition-all cursor-pointer disabled:opacity-55"
            >
              {completing ? '等等...' : canComplete ? '聊完啦' : '先聊几句'}
            </button>
          )}
        </div>
        {/* 错误/提示必须可见 — 不再静默失败 */}
        {error && (
          <p className="mt-1.5 text-[10px] text-brand-error px-1 leading-relaxed">⚠️ {error}</p>
        )}
      </div>
    )
  }

  // ---- 完整模式：欢迎页的今日任务卡 ----
  const nodeProgress = progress
    ? Math.round((progress.nodesCompleted / Math.max(1, progress.targetNodes)) * 100)
    : 0

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="w-full max-w-sm mx-auto bg-[#0D0D0D] border border-[#1A1A1A] rounded-3xl p-4 md:p-5 text-left pointer-events-auto"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Target className="w-4 h-4 text-brand-accent" />
          <span className="text-xs font-mono tracking-widest text-text-primary uppercase">今天的节奏</span>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-brand-accent/10 border border-brand-accent/25 text-brand-accent">
          聊 {data?.period?.dailyQuota?.units ?? 1} 次就够
        </span>
      </div>

      {/* 周期进度条（目标梯度可见） */}
      {progress && (
        <div className="mb-3">
          <div className="flex justify-between text-[10px] font-mono text-text-secondary/60 mb-1.5">
            <span>第 {progress.daysElapsed ?? '—'}/{progress.horizonDays} 天</span>
            <span>聊过 {progress.nodesCompleted}/{progress.targetNodes} 个话题</span>
          </div>
          <div className="w-full h-1 bg-[#0A0A0A] rounded-full overflow-hidden">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${nodeProgress}%` }}
              transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
              className="h-full bg-gradient-to-r from-brand-accent/60 to-brand-accent"
            />
          </div>
        </div>
      )}

      {/* 任务列表 */}
      <div className="space-y-2">
        {commitment.tasks.map((task, idx) => {
          const Icon = TASK_ICONS[task.type] || Target
          return (
            <div key={`${task.type}-${idx}`} className="flex items-start gap-2.5 bg-[#0A0A0A] border border-[#141414] rounded-2xl px-3 py-2.5">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${TASK_TONE[task.type] || 'text-text-secondary'}`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-text-primary">{task.title}</span>
                  <span className="text-[9px] font-mono text-text-secondary/40 shrink-0">~{task.expectedMinutes}min</span>
                </div>
                {task.prompt && (
                  <p className="text-[11px] text-text-secondary/80 mt-0.5 leading-relaxed">{task.prompt}</p>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* 完成状态 / 降档提示 */}
      <AnimatePresence>
        {isCompleted ? (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-3 flex items-center justify-center gap-2 py-2 rounded-2xl bg-brand-accent/10 border border-brand-accent/25"
          >
            <CheckCircle2 className="w-4 h-4 text-brand-accent" />
            <span className="text-xs font-semibold text-brand-accent">
              今天聊得不错
              {completeResult?.delta !== undefined && ` · 又顺了 ${completeResult.delta.toFixed(2)}`}
            </span>
            {completeResult?.completedNode && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-accent text-black font-bold">🎉 节点完成</span>
            )}
          </motion.div>
        ) : (
          commitment.status === 'adjusted' && (
            <p className="mt-3 text-[10px] text-text-secondary/50 text-center leading-relaxed">
              今天轻松点也没关系 —— 少聊一次也是进步
            </p>
          )
        )}
      </AnimatePresence>
    </motion.div>
  )
}
