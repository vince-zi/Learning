'use client'

import React from 'react'
import { motion } from 'framer-motion'
import { AlertTriangle, ArrowRight, BookOpen, CheckCircle2, Clock3, Info, Loader2, Sparkles, Target } from 'lucide-react'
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
  resolved: { label: '已处理', className: 'text-brand-hint border-brand-hint/25 bg-brand-hint/10' },
  independent: { label: '独立复用', className: 'text-brand-accent border-brand-accent/25 bg-brand-accent/10' },
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-2xl border border-divider bg-[#121212] px-3 py-3 min-w-0">
      <div className="text-[10px] text-text-secondary font-mono tracking-wider truncate">{label}</div>
      <div className="mt-1 text-lg text-text-primary font-display">{value}</div>
    </div>
  )
}

function EvidenceRow({ item }: { item: SessionReportEvidence }) {
  const status = evidenceStatus[item.status]
  return (
    <div className="rounded-2xl border border-divider bg-[#121212] p-4 flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] text-text-secondary font-mono tracking-wider">{item.errorLabel}</span>
        <span className={'px-2 py-1 rounded-full border text-[10px] font-mono shrink-0 ' + status.className}>{status.label}</span>
      </div>
      <div className="grid gap-2">
        <div>
          <span className="block text-[10px] text-text-secondary mb-1">原句</span>
          <p className="text-sm text-brand-error/90 leading-relaxed">{item.original}</p>
        </div>
        <div className="flex items-center gap-2 text-divider">
          <div className="h-px flex-1 bg-divider" />
          <ArrowRight className="w-3.5 h-3.5 text-brand-accent" />
          <div className="h-px flex-1 bg-divider" />
        </div>
        <div>
          <span className="block text-[10px] text-text-secondary mb-1">记录的修正</span>
          <p className="text-sm text-brand-accent/90 leading-relaxed">{item.corrected || '本轮没有保存明确的修正句'}</p>
        </div>
      </div>
      {item.independentUse && (
        <div className="rounded-xl border border-brand-accent/15 bg-brand-accent/5 px-3 py-2">
          <span className="block text-[10px] text-brand-accent/70 mb-1">后续独立复用</span>
          <p className="text-xs text-brand-accent/90 leading-relaxed">{item.independentUse}</p>
        </div>
      )}
    </div>
  )
}

export function SummaryModal({ summaryData, onClose }: SummaryModalProps) {
  if (!summaryData) return null

  if (summaryData.isLoading) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xl p-4 md:p-8 pointer-events-auto">
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          className="w-full max-w-lg bg-[#0D0D0D] border border-brand-accent/20 rounded-3xl p-6 md:p-8 flex flex-col gap-6 shadow-[0_0_50px_rgba(0,255,157,0.15)] relative overflow-hidden"
        >
          <div className="absolute -top-24 -left-24 w-48 h-48 rounded-full blur-[80px] bg-brand-accent/10 pointer-events-none" />
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-brand-accent text-xs font-mono tracking-widest uppercase">
              <Loader2 className="w-4 h-4 animate-spin text-brand-accent" />
              <span>本轮学习结算</span>
            </div>
            <h3 className="text-xl font-display text-text-primary tracking-wide leading-snug">正在整理本轮证据...</h3>
          </div>
          <div className="h-px bg-divider" />
          <div className="flex flex-col gap-4 py-4 items-center justify-center min-h-[160px]">
            <Loader2 className="w-8 h-8 animate-spin text-brand-accent mb-4" />
            <p className="text-xs text-text-secondary animate-pulse tracking-wide">正在读取本轮表达和纠错记录...</p>
          </div>
          <div className="h-px bg-divider" />
          <div className="flex justify-end">
            <button
              onClick={onClose}
              className="px-6 py-2.5 bg-brand-accent/10 border border-brand-accent/30 rounded-2xl text-xs font-medium text-brand-accent cursor-pointer hover:bg-brand-accent/20 transition-all duration-300"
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
  const reportTitle = report?.narrative.title || summaryData.title || (isNotice ? '对话未产生积累' : '本轮学习结算')
  const reportSummary = report?.narrative.summary || summaryData.summary || (isNotice ? '本轮对话过短，系统无法形成可核验的学习结论。' : '')
  const reportInsight = report?.narrative.insight || summaryData.insight
  const reportTags = report?.narrative.tags || summaryData.tags || []

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-xl p-4 md:p-8 pointer-events-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className={'w-full max-w-2xl max-h-[90dvh] overflow-y-auto bg-[#0D0D0D] border rounded-3xl p-5 md:p-8 flex flex-col gap-5 shadow-[0_0_50px_rgba(0,0,0,0.5)] relative ' + (isNotice ? 'border-brand-hint/20 shadow-[0_0_50px_rgba(0,229,255,0.08)]' : 'border-brand-accent/20 shadow-[0_0_50px_rgba(0,255,157,0.15)]')}
      >
        <div className={'absolute -top-24 -left-24 w-48 h-48 rounded-full blur-[80px] pointer-events-none ' + (isNotice ? 'bg-brand-hint/10' : 'bg-brand-accent/10')} />
        <div className="flex flex-col gap-2 relative">
          <div className={'flex items-center gap-2 text-xs font-mono tracking-widest uppercase ' + (isNotice ? 'text-brand-hint' : 'text-brand-accent')}>
            {isNotice ? <Info className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
            <span>{isNotice ? '结算提示' : '本轮学习结算'}</span>
          </div>
          <h3 className="text-xl font-display text-text-primary tracking-wide leading-snug">{reportTitle}</h3>
        </div>

        {summaryData.persistenceWarning && (
          <div className="flex items-start gap-2 rounded-2xl border border-brand-hint/25 bg-brand-hint/10 px-4 py-3 text-xs leading-relaxed text-brand-hint">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{summaryData.persistenceWarning}</span>
          </div>
        )}

        <div className="h-px bg-divider" />

        {report ? (
          <div className="flex flex-col gap-5 relative">
            <section className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[10px] text-text-secondary uppercase font-mono tracking-wider">
                <Clock3 className="w-3.5 h-3.5" />
                本轮概况
              </div>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                <Stat label="有效表达" value={report.stats.userTurns} />
                <Stat label="AI回应" value={report.stats.assistantTurns} />
                <Stat label="本轮时长" value={report.stats.activeMinutes === null ? '—' : String(report.stats.activeMinutes) + ' 分钟'} />
                <Stat label="记录问题" value={report.stats.errorsDetected} />
                <Stat label="独立复用" value={report.stats.independentUses} />
              </div>
            </section>

            <section className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[10px] text-text-secondary uppercase font-mono tracking-wider">
                <Target className="w-3.5 h-3.5" />
                核心问题
              </div>
              <p className="text-sm text-text-secondary leading-relaxed bg-[#121212] border border-divider rounded-2xl p-4">{reportSummary}</p>
            </section>

            {report.evidence.length > 0 && (
              <section className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[10px] text-text-secondary uppercase font-mono tracking-wider">
                    <BookOpen className="w-3.5 h-3.5" />
                    真实证据
                  </div>
                  <span className="text-[10px] text-text-secondary font-mono">原句 → 修正句</span>
                </div>
                <div className="flex flex-col gap-3">
                  {report.evidence.map(item => <EvidenceRow key={item.id} item={item} />)}
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-brand-hint/20 bg-brand-hint/5 p-4 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[10px] text-brand-hint uppercase font-mono tracking-wider">
                {report.mastery.status === 'independent' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Info className="w-3.5 h-3.5" />}
                掌握状态
              </div>
              <div className="text-sm text-text-primary">{report.mastery.label}</div>
              <p className="text-xs text-text-secondary leading-relaxed">{report.mastery.detail}</p>
            </section>

            <section className="rounded-2xl border border-brand-accent/25 bg-brand-accent/5 p-4 flex flex-col gap-2">
              <div className="flex items-center gap-2 text-[10px] text-brand-accent uppercase font-mono tracking-wider">
                <ArrowRight className="w-3.5 h-3.5" />
                下一步
              </div>
              <div className="text-sm text-text-primary">{report.nextAction.title}</div>
              <p className="text-xs text-text-secondary leading-relaxed">{report.nextAction.detail}</p>
            </section>

            {reportInsight && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] text-text-secondary uppercase font-mono tracking-wider">我的下一步认识</span>
                <p className="text-xs text-brand-accent/80 italic leading-relaxed bg-brand-accent/5 border border-brand-accent/25 rounded-2xl p-4">“ {reportInsight} ”</p>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] text-text-secondary uppercase font-mono tracking-wider">{isNotice ? '提示详情' : '发现点核心解析'}</span>
              <p className="text-sm text-text-secondary leading-relaxed bg-[#121212] border border-divider rounded-2xl p-4">{reportSummary}</p>
            </div>
            {reportInsight && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] text-text-secondary uppercase font-mono tracking-wider">你的学习感悟</span>
                <p className="text-xs text-brand-accent/80 italic leading-relaxed bg-brand-accent/5 border border-brand-accent/25 rounded-2xl p-4">“ {reportInsight} ”</p>
              </div>
            )}
          </div>
        )}

        {!isNotice && reportTags.length > 0 && (
          <div className="flex flex-col gap-2 relative">
            <span className="text-[10px] text-text-secondary uppercase font-mono tracking-wider">本轮标签</span>
            <div className="flex flex-wrap gap-2">
              {reportTags.map((tag, idx) => (
                <span key={tag + '-' + idx} className="px-3 py-1 bg-brand-accent/10 border border-brand-accent/20 rounded-full text-[10px] text-brand-accent tracking-wider font-medium"># {tag}</span>
              ))}
            </div>
          </div>
        )}

        <div className="h-px bg-divider" />
        <button
          onClick={onClose}
          className={'w-full px-6 py-3 text-[#000000] text-xs font-bold tracking-widest uppercase rounded-full hover:scale-[1.02] transition-transform cursor-pointer text-center font-sans ' + (isNotice ? 'bg-brand-hint shadow-[0_0_20px_rgba(0,229,255,0.1)]' : 'bg-brand-accent shadow-[0_0_20px_rgba(0,255,157,0.1)]')}
        >
          {isNotice ? '我知道了' : '确认并返回主页'}
        </button>
      </motion.div>
    </div>
  )
}
