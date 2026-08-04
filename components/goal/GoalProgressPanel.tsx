'use client'

// ============================================================
// Goal Progress Panel — 目标周期面板（个人画像页）
//
// - 周期三目标进度：知识节点 / 产出句数 / 复习次数（目标梯度可见）
// - 全节点掌握度列表（0→1 连续量）
// - 系统校准状态（速率系数 / 配额系数 / 周末系数）
// - 开始新周期（放弃当前周期，由知识量重新规划）
// ============================================================

import { useCallback, useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { CheckCircle2, Loader2, RefreshCw, Target } from 'lucide-react'
import { ensureUserIdentity } from '@/lib/user-id'

const NODE_LABELS: Record<string, string> = {
  'self-intro': '自我介绍',
  'daily-routine': '日常起居',
  'likes-dislikes': '兴趣情感',
  'everyday-situations': '日常口语',
  'question-asking': '提问交流',
  'opinion-expression': '观点表达',
  'comparing-discussing': '对比讨论',
  'storytelling': '故事叙事',
  'abstract-thinking': '抽象思维',
}

interface ProgressBarProps {
  label: string
  current: number
  target: number
  tone?: string
}

function ProgressBar({ label, current, target, tone = 'bg-brand-accent' }: ProgressBarProps) {
  const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0
  return (
    <div>
      <div className="flex justify-between text-[10px] font-mono mb-1.5">
        <span className="text-text-secondary/70">{label}</span>
        <span className="text-text-secondary/50">
          {current}
          <span className="text-text-secondary/30">/{target}</span>
        </span>
      </div>
      <div className="w-full h-1.5 bg-[#0A0A0A] rounded-full overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          className={`h-full rounded-full ${tone}`}
        />
      </div>
    </div>
  )
}

export function GoalProgressPanel() {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    await ensureUserIdentity()
    try {
      const res = await fetch('/api/goals')
      if (!res.ok) throw new Error('加载失败')
      setData(await res.json())
    } catch (e) {
      console.error('[GoalProgressPanel]', e)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleNewPeriod = async () => {
    if (creating) return
    setCreating(true)
    try {
      const res = await fetch('/api/goals', { method: 'POST' })
      if (!res.ok) throw new Error('创建失败')
      await load()
    } catch (e) {
      console.error('[GoalProgressPanel] create period failed', e)
    } finally {
      setCreating(false)
    }
  }

  const progress = data?.periodProgress
  const mastery = data?.allMastery || []
  const calibration = data?.calibration

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      whileInView={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.15 }}
      className="bg-[#0D0D0D] border border-[#1A1A1A] p-5 md:p-6 rounded-3xl shadow-sm pointer-events-auto"
    >
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <Target className="w-4 h-4 text-brand-accent" />
          <h3 className="text-sm font-semibold text-text-primary tracking-wide">学习节奏</h3>
        </div>
        <button
          onClick={handleNewPeriod}
          disabled={creating}
          className="flex items-center gap-1.5 text-[10px] font-mono tracking-wider px-3 py-1.5 rounded-full bg-transparent border border-[#1A1A1A] text-text-secondary hover:text-brand-accent hover:border-brand-accent/30 transition-all cursor-pointer disabled:opacity-55"
        >
          {creating ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
          新周期
        </button>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-6 text-text-secondary/40">
          <Loader2 className="w-4 h-4 animate-spin" />
        </div>
      )}

      {!loading && !data && (
        <p className="text-[11px] text-text-secondary/50 py-4 text-center">目标系统暂不可用</p>
      )}

      {!loading && data && (
        <>
          {progress ? (
            <div className="space-y-3">
              <ProgressBar label="聊过的话题" current={progress.nodesCompleted} target={progress.targetNodes} />
              <ProgressBar label="说过的话" current={progress.sentencesProduced} target={progress.targetSentences} tone="bg-[#C9A15D]" />
              <ProgressBar label="再顺一遍" current={progress.reviewsDone} target={progress.targetReviews} tone="bg-[#00E5FF]" />
              <p className="text-[9px] font-mono text-text-secondary/35 pt-1">
                第 {progress.daysElapsed}/{progress.horizonDays} 天 · 按你的节奏来，不会让你吃不消
              </p>
            </div>
          ) : (
            <p className="text-[11px] text-text-secondary/50">还没开始</p>
          )}

          {/* 节点掌握度 */}
          {mastery.length > 0 && (
            <div className="mt-5 pt-4 border-t border-[#1A1A1A] space-y-2">
              <p className="text-[9px] font-mono tracking-widest text-text-secondary/40 uppercase mb-2">节点掌握度</p>
              {mastery.slice(0, 9).map((m: any) => {
                const label = NODE_LABELS[m.nodeId] || m.nodeId
                const pct = Math.round((m.mastery || 0) * 100)
                const done = m.mastery >= 0.8
                return (
                  <div key={m.nodeId} className="flex items-center gap-3">
                    <span className={`w-16 shrink-0 text-[10px] ${done ? 'text-brand-accent' : 'text-text-secondary/70'}`}>
                      {label}
                    </span>
                    <div className="flex-1 h-1 bg-[#0A0A0A] rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.6 }}
                        className={`h-full rounded-full ${done ? 'bg-brand-accent' : 'bg-brand-accent/30'}`}
                      />
                    </div>
                    <span className={`w-9 shrink-0 text-right text-[9px] font-mono ${done ? 'text-brand-accent' : 'text-text-secondary/40'}`}>
                      {done ? '✓' : `${pct}%`}
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          {/* 校准状态 */}
          {calibration && (
            <div className="mt-5 pt-4 border-t border-[#1A1A1A] flex items-center justify-between">
              <div className="flex gap-4 text-[9px] font-mono text-text-secondary/40">
                <span>速率 ×{calibration.speedFactor?.toFixed(2) ?? '—'}</span>
                <span>配额 ×{calibration.quotaMultiplier?.toFixed(2) ?? '—'}</span>
                {calibration.weekendFactor !== undefined && calibration.weekendFactor < 1 && (
                  <span className="text-[#C9A15D]">周末 ×{calibration.weekendFactor}</span>
                )}
              </div>
              <CheckCircle2 className="w-3.5 h-3.5 text-brand-accent/60" />
            </div>
          )}
        </>
      )}
    </motion.div>
  )
}
