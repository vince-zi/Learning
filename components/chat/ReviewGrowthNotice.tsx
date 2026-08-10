'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import { ArrowRight, CalendarClock, ChevronDown, ChevronUp, Shuffle, Sparkles } from 'lucide-react'
import {
  getReviewGrowthStageCopy,
  type ReviewGrowthEvidence,
} from '@/lib/review/growth-evidence'

interface ReviewGrowthNoticeProps {
  evidence: ReviewGrowthEvidence
  onContinue: () => void
  onStartNextScene?: () => void
  onEndSession: () => void
  isEndingSession?: boolean
}

export function ReviewGrowthNotice({
  evidence,
  onContinue,
  onStartNextScene,
  onEndSession,
  isEndingSession = false,
}: ReviewGrowthNoticeProps) {
  const [showDetails, setShowDetails] = useState(false)
  const stage = getReviewGrowthStageCopy(evidence.stage)
  const canStartNextScene = Boolean(
    onStartNextScene && (evidence.stage === 'independent' || evidence.stage === 'transfer_ready'),
  )
  const scheduleLabel = evidence.recommendedDelayDays === 1
    ? '明天'
    : evidence.recommendedDelayDays > 1
      ? `${evidence.recommendedDelayDays} 天后`
      : null
  const nextSceneLabel = evidence.stage === 'independent' ? '进入第二场景' : '再换一个场景'

  return (
    <motion.aside
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="mx-auto w-full max-w-xl rounded-2xl border border-brand-accent/25 bg-brand-accent/[0.06] p-4 shadow-[0_0_24px_rgba(0,255,157,0.08)]"
      aria-label="本轮成长证据"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-accent/10">
          <Sparkles className="h-4 w-4 text-brand-accent" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-mono tracking-[0.14em] text-brand-accent/75">
            {stage.label}
          </div>
          <h3 className="mt-1 text-sm font-semibold text-text-primary">{evidence.title}</h3>
          <p className="mt-2 rounded-xl border border-white/5 bg-black/20 px-3 py-2 text-xs leading-relaxed text-brand-accent">
            “{evidence.referenceText}”
          </p>

          {scheduleLabel ? (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-[11px] leading-relaxed text-text-secondary">
              <CalendarClock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-accent" />
              <span>系统已安排：{scheduleLabel}再次自然遇见，形成间隔记忆证据。</span>
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => setShowDetails(value => !value)}
            aria-expanded={showDetails}
            className="mt-3 flex items-center gap-1 text-[11px] text-text-secondary transition-colors hover:text-text-primary"
          >
            {showDetails ? '收起证据说明' : '为什么这是一次进步'}
            {showDetails ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>

          {showDetails ? (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-text-secondary"
            >
              <p>{evidence.detail}</p>
              <p>{evidence.nextAction}</p>
            </motion.div>
          ) : null}

          <div className="mt-4 flex flex-wrap gap-2">
            {canStartNextScene ? (
              <button
                type="button"
                onClick={onStartNextScene}
                disabled={isEndingSession}
                className="flex items-center gap-1 rounded-full bg-brand-accent px-3 py-1.5 text-[11px] font-semibold text-black transition-transform hover:scale-[1.02] disabled:cursor-wait disabled:opacity-60"
              >
                <Shuffle className="h-3 w-3" />
                {nextSceneLabel}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onContinue}
              className="rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-medium text-text-secondary transition-colors hover:border-brand-accent/30 hover:text-brand-accent"
            >
              {scheduleLabel ? `继续聊天 · 已安排${scheduleLabel}` : '继续自然聊天'}
            </button>
            <button
              type="button"
              onClick={onEndSession}
              disabled={isEndingSession}
              className="flex items-center gap-1 rounded-full border border-white/10 px-3 py-1.5 text-[11px] font-medium text-text-secondary transition-colors hover:border-brand-accent/30 hover:text-brand-accent disabled:cursor-wait disabled:opacity-60"
            >
              {isEndingSession ? '正在生成回顾…' : '结束本轮并查看成长'}
              {!isEndingSession ? <ArrowRight className="h-3 w-3" /> : null}
            </button>
          </div>
        </div>
      </div>
    </motion.aside>
  )
}
