'use client'

import { useState } from 'react'
import { motion } from 'framer-motion'
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Clock3,
  Info,
  Loader2,
  Sparkles,
  Target,
} from 'lucide-react'
import type { SessionReport, SessionReportEvidence } from '@/lib/learning/session-report'

interface SummaryData {
  title?: string
  summary?: string
  insight?: string
  tags?: string[]
  report?: SessionReport | null
  reportData?: SessionReport | null
  persistenceWarning?: string
  isNotice?: boolean
  isLoading?: boolean
}

interface SummaryModalProps {
  summaryData: SummaryData | null
  onClose: () => void
}

const evidenceStatus: Record<SessionReportEvidence['status'], { label: string; className: string }> = {
  needs_review: { label: '待温习', className: 'text-brand-error border-brand-error/25 bg-brand-error/10' },
  resolved: { label: '正在内化', className: 'text-brand-hint border-brand-hint/25 bg-brand-hint/10' },
  independent: { label: '已能独立表达', className: 'text-brand-accent border-brand-accent/25 bg-brand-accent/10' },
  transferred: { label: '已在新场景用出', className: 'text-brand-accent border-brand-accent/25 bg-brand-accent/10' },
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="min-w-0 rounded-2xl border border-divider bg-[#121212] px-3 py-3">
      <div className="truncate font-mono text-[10px] tracking-wider text-text-secondary">{label}</div>
      <div className="mt-1 font-display text-lg text-text-primary">{value}</div>
    </div>
  )
}

function EvidenceRow({ item }: { item: SessionReportEvidence }) {
  const status = evidenceStatus[item.status]

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-divider bg-[#121212] p-4">
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[10px] tracking-wider text-text-secondary">{item.errorLabel}</span>
        <span className={'shrink-0 rounded-full border px-2 py-1 font-mono text-[10px] ' + status.className}>
          {status.label}
        </span>
      </div>
      <div className="grid gap-2">
        <div>
          <span className="mb-1 block text-[10px] text-text-secondary">当时的表达</span>
          <p className="text-sm leading-relaxed text-text-secondary">{item.original}</p>
        </div>
        <div className="flex items-center gap-2 text-divider">
          <div className="h-px flex-1 bg-divider" />
          <ArrowRight className="h-3.5 w-3.5 text-brand-accent" />
          <div className="h-px flex-1 bg-divider" />
        </div>
        <div>
          <span className="mb-1 block text-[10px] text-text-secondary">更自然的参考</span>
          <p className="text-sm leading-relaxed text-brand-accent/90">
            {item.corrected || '本轮没有保存明确的参考表达'}
          </p>
        </div>
      </div>
      {item.independentUse && (
        <div className="rounded-xl border border-brand-accent/15 bg-brand-accent/5 px-3 py-2">
          <span className="mb-1 block text-[10px] text-brand-accent/70">
            {item.status === 'transferred' ? '本轮新场景证据' : '本轮独立表达'}
          </span>
          <p className="text-xs leading-relaxed text-brand-accent/90">{item.independentUse}</p>
        </div>
      )}
    </div>
  )
}

export function SummaryModal({ summaryData, onClose }: SummaryModalProps) {
  const [showDetails, setShowDetails] = useState(false)

  if (!summaryData) return null

  if (summaryData.isLoading) {
    return (
      <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl md:p-8">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="relative flex w-full max-w-lg flex-col gap-6 overflow-hidden rounded-3xl border border-brand-accent/20 bg-[#0D0D0D] p-6 shadow-[0_0_50px_rgba(0,255,157,0.15)] md:p-8"
        >
          <div className="pointer-events-none absolute -left-24 -top-24 h-48 w-48 rounded-full bg-brand-accent/10 blur-[80px]" />
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-widest text-brand-accent">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>成长回顾生成中</span>
            </div>
            <h3 className="font-display text-xl leading-snug tracking-wide text-text-primary">正在整理本轮成长证据...</h3>
          </div>
          <div className="h-px bg-divider" />
          <div className="flex min-h-[160px] flex-col items-center justify-center gap-4 py-4">
            <Loader2 className="mb-4 h-8 w-8 animate-spin text-brand-accent" />
            <p className="animate-pulse text-xs tracking-wide text-text-secondary">正在核对对话记录、独立表达与场景迁移...</p>
          </div>
          <div className="h-px bg-divider" />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="cursor-pointer rounded-2xl border border-brand-accent/30 bg-brand-accent/10 px-6 py-2.5 text-xs font-medium text-brand-accent transition-all duration-300 hover:bg-brand-accent/20"
            >
              稍后查看
            </button>
          </div>
        </motion.div>
      </div>
    )
  }

  const isNotice = summaryData.isNotice
  const report = summaryData.report || summaryData.reportData || null
  const reportTitle = isNotice ? (summaryData.title || '本轮对话较短') : '本轮成长回顾'
  const reportSummary = report?.narrative.summary
    || summaryData.summary
    || (isNotice ? '本轮对话较短，下一次多聊几句，系统才能留下可靠的成长证据。' : '')
  const reportInsight = report?.narrative.insight || summaryData.insight
  const reportTags = report?.narrative.tags || summaryData.tags || []
  const growthEvidence = report?.evidence.filter(item => (
    item.status === 'independent' || item.status === 'transferred'
  )) || []
  const allEvidence = report?.evidence || []

  return (
    <div className="pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xl md:p-8">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className={'relative flex max-h-[90dvh] w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-3xl border bg-[#0D0D0D] p-5 shadow-[0_0_50px_rgba(0,0,0,0.5)] md:p-8 ' + (isNotice
          ? 'border-brand-hint/20 shadow-[0_0_50px_rgba(0,229,255,0.08)]'
          : 'border-brand-accent/30 shadow-[0_0_60px_rgba(0,255,157,0.12)]')}
      >
        <div className={'pointer-events-none absolute -left-24 -top-24 h-48 w-48 rounded-full blur-[80px] ' + (isNotice ? 'bg-brand-hint/10' : 'bg-brand-accent/15')} />
        <div className="relative flex flex-col gap-2">
          <div className={'flex items-center gap-2 font-mono text-xs uppercase tracking-widest ' + (isNotice ? 'text-brand-hint' : 'text-brand-accent')}>
            {isNotice ? <Info className="h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
            <span>{isNotice ? '回顾提示' : '本轮成长证据'}</span>
          </div>
          <h3 className="font-display text-2xl leading-snug tracking-wide text-text-primary">{reportTitle}</h3>
        </div>

        {summaryData.persistenceWarning && (
          <div className="flex items-start gap-2 rounded-2xl border border-brand-hint/25 bg-brand-hint/10 px-4 py-3 text-xs leading-relaxed text-brand-hint">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{summaryData.persistenceWarning}</span>
          </div>
        )}

        <div className="h-px bg-divider" />

        {report ? (
          <div className="relative flex flex-col gap-5">
            <section className="flex flex-col gap-2">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-text-secondary">
                <Target className="h-3.5 w-3.5 text-brand-accent" />
                本轮观察
              </div>
              <p className="rounded-2xl border border-divider bg-[#121212] p-4 text-sm leading-relaxed text-text-secondary">{reportSummary}</p>
            </section>

            {growthEvidence.length > 0 && (
              <section className="flex flex-col gap-3">
                <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-wider text-brand-accent">
                  <Sparkles className="h-4 w-4" />
                  本轮新出现的成长证据
                </div>
                <div className="flex flex-col gap-3">
                  {growthEvidence.map(item => {
                    const status = evidenceStatus[item.status]
                    return (
                      <div key={item.id} className="flex flex-col gap-2.5 rounded-2xl border border-brand-accent/25 bg-brand-accent/5 p-4 shadow-[0_0_20px_rgba(0,255,157,0.05)]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-medium text-brand-accent/80">{item.errorLabel || '自然表达'}</span>
                          <span className={'rounded-full border px-2.5 py-0.5 font-mono text-[10px] ' + status.className}>
                            {status.label}
                          </span>
                        </div>
                        <div className="rounded-xl border border-white/5 bg-black/40 p-3 text-sm font-medium leading-relaxed text-text-primary">
                          {item.independentUse || item.corrected || item.original}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            <section className="flex flex-col gap-2 rounded-2xl border border-brand-accent/25 bg-brand-accent/5 p-4">
              <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-brand-accent">
                <ArrowRight className="h-3.5 w-3.5" />
                AI 建议 · 你可以自由选择
              </div>
              <div className="text-sm font-medium text-text-primary">{report.nextAction.title}</div>
              <p className="text-xs leading-relaxed text-text-secondary">{report.nextAction.detail}</p>
            </section>

            <section className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowDetails(value => !value)}
                aria-expanded={showDetails}
                className="flex cursor-pointer items-center justify-between rounded-2xl border border-divider bg-[#121212] p-3.5 text-left transition-colors hover:border-brand-hint/30"
              >
                <div className="flex items-center gap-2 font-mono text-xs text-text-secondary">
                  <BookOpen className="h-4 w-4 text-brand-hint" />
                  <span>查看成长证据与数据</span>
                </div>
                <span className="font-mono text-xs text-brand-hint">{showDetails ? '收起 ▲' : '展开 ▼'}</span>
              </button>

              {showDetails && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="flex flex-col gap-4 pt-2"
                >
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-text-secondary">
                    <Clock3 className="h-3.5 w-3.5 text-brand-accent" />
                    本轮数据
                  </div>
                  <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                    <Stat label="对话轮次" value={`${report.stats.userTurns} 轮`} />
                    <Stat label="独立表达" value={`${report.stats.independentUses} 次`} />
                    <Stat label="场景迁移" value={`${report.stats.transferUses ?? 0} 次`} />
                    <Stat label="对话时长" value={report.stats.activeMinutes === null ? '—' : `${report.stats.activeMinutes} 分钟`} />
                  </div>
                  {allEvidence.map(item => <EvidenceRow key={item.id} item={item} />)}
                  {reportInsight && (
                    <div className="flex flex-col gap-1.5">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-text-secondary">学习感悟</span>
                      <p className="rounded-2xl border border-brand-accent/25 bg-brand-accent/5 p-4 text-xs italic leading-relaxed text-brand-accent/80">“ {reportInsight} ”</p>
                    </div>
                  )}
                  {reportTags.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {reportTags.map((tag, index) => (
                        <span key={`${tag}-${index}`} className="rounded-full border border-brand-accent/20 bg-brand-accent/10 px-3 py-1 text-[10px] font-medium tracking-wider text-brand-accent">
                          # {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
            </section>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="font-mono text-[10px] uppercase tracking-wider text-text-secondary">{isNotice ? '提示详情' : '本轮观察'}</span>
              <p className="rounded-2xl border border-divider bg-[#121212] p-4 text-sm leading-relaxed text-text-secondary">{reportSummary}</p>
            </div>
            {reportInsight && (
              <div className="flex flex-col gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-text-secondary">学习感悟</span>
                <p className="rounded-2xl border border-brand-accent/25 bg-brand-accent/5 p-4 text-xs italic leading-relaxed text-brand-accent/80">“ {reportInsight} ”</p>
              </div>
            )}
          </div>
        )}

        <div className="h-px bg-divider" />
        <button
          type="button"
          onClick={onClose}
          className={'w-full cursor-pointer rounded-full px-6 py-3.5 text-center font-sans text-xs font-bold uppercase tracking-widest text-black transition-transform hover:scale-[1.02] ' + (isNotice
            ? 'bg-brand-hint shadow-[0_0_20px_rgba(0,229,255,0.1)]'
            : 'bg-brand-accent shadow-[0_0_25px_rgba(0,255,157,0.25)]')}
        >
          {isNotice ? '我知道了' : '保存回顾并返回主页'}
        </button>
      </motion.div>
    </div>
  )
}
