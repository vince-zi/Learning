// ============================================================
// Learning settlement report
// 事实来自本轮消息与 error_records；叙述可以由模型润色，但不能替代事实。
// ============================================================

import {
  parseReviewGrowthEvidence,
  type ReviewEvidenceKind,
  type ReviewGrowthStage,
} from '@/lib/review/growth-evidence'

export type SessionReportEvidenceStatus = 'needs_review' | 'resolved' | 'independent' | 'transferred'
export type SessionReportMasteryStatus = 'not_tested' | 'needs_review' | 'partial' | 'resolved' | 'independent' | 'transferred'
export type SessionReportNextActionKind = 'review' | 'transfer' | 'continue'

export interface SessionReportMessageInput {
  id?: string
  role?: string
  content?: string | null
  created_at?: string | null
  createdAt?: string | null
}

export interface SessionReportErrorInput {
  id?: string | null
  original_text?: string | null
  corrected_text?: string | null
  error_type?: string | null
  error_pattern?: string | null
  noted_by_user?: boolean | null
  resolved_in_session?: boolean | null
  review_evidence?: unknown
  created_at?: string | null
}

export interface SessionReportStats {
  userTurns: number
  assistantTurns: number
  activeMinutes: number | null
  errorsDetected: number
  resolvedIssues: number
  independentUses: number
  transferUses: number
}

export interface SessionReportEvidence {
  id: string
  errorType: string
  errorLabel: string
  original: string
  corrected: string | null
  status: SessionReportEvidenceStatus
  independentUse: string | null
  evidenceKind: ReviewEvidenceKind | null
  growthStage: ReviewGrowthStage | null
  masteryLevel: number | null
  createdAt: string | null
}

export interface SessionReportCoreIssue {
  errorType: string
  errorLabel: string
  evidenceId: string
  original: string
  corrected: string | null
}

export interface SessionReportMastery {
  status: SessionReportMasteryStatus
  label: string
  detail: string
}

export interface SessionReportNextAction {
  kind: SessionReportNextActionKind
  title: string
  detail: string
  targetErrorId?: string
}

export interface SessionReportNarrative {
  title: string
  summary: string
  insight: string
  tags: string[]
}

export interface SessionReportFacts {
  stats: SessionReportStats
  coreIssue: SessionReportCoreIssue | null
  evidence: SessionReportEvidence[]
  mastery: SessionReportMastery
  nextAction: SessionReportNextAction
  confidence: 'low' | 'medium' | 'high'
}

export interface SessionReport extends SessionReportFacts {
  version: 1
  sessionId: string
  generatedAt: string
  narrative: SessionReportNarrative
}

const ERROR_LABELS: Record<string, string> = {
  'grammar-tense': '时态',
  'grammar-article': '冠词',
  'grammar-preposition': '介词搭配',
  'grammar-word-order': '语序',
  'grammar-agreement': '主谓一致',
  'grammar-number': '单复数',
  'vocabulary-choice': '词汇选择',
  'vocabulary-collocation': '词汇搭配',
  'expression-chinglish': '自然表达',
  'expression-incomplete': '完整句表达',
}

const GENERIC_MESSAGE_FILTER = new Set(['hi', 'hello', 'hey', 'ok', 'yes', 'no', 'thanks', 'thank you', 'bye', 'goodbye'])

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function messageTime(message: SessionReportMessageInput): number | null {
  const raw = message.created_at || message.createdAt
  if (!raw) return null
  const time = new Date(raw).getTime()
  return Number.isFinite(time) ? time : null
}

function normalizeForComparison(value: string): string {
  return value
    .toLowerCase()
    .replace(/[“”"'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
}

function isMeaningfulUserMessage(value: string): boolean {
  const normalized = value.toLowerCase().trim().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ')
  if (!normalized) return false
  if (GENERIC_MESSAGE_FILTER.has(normalized)) return false
  return normalized.replace(/ /g, '').length >= 2
}

export function getSessionReportErrorLabel(errorType: string | null | undefined): string {
  const normalized = text(errorType)
  return ERROR_LABELS[normalized] || (normalized ? '表达准确度' : '表达问题')
}

function findIndependentUse(
  error: SessionReportErrorInput,
  messages: SessionReportMessageInput[],
): string | null {
  const corrected = text(error.corrected_text)
  if (!corrected) return null

  const correctedNormalized = normalizeForComparison(corrected)
  if (!correctedNormalized) return null

  const errorTime = error.created_at ? new Date(error.created_at).getTime() : NaN
  for (const message of messages) {
    if (message.role !== 'user') continue
    const content = text(message.content)
    if (!content || normalizeForComparison(content) !== correctedNormalized) continue

    const currentTime = messageTime(message)
    // 没有时间戳时不把相同的原始消息误判为“后来独立复用”。
    if (!Number.isFinite(errorTime) || currentTime === null || currentTime <= errorTime) continue
    return content
  }
  return null
}

function getEvidenceStatus(
  error: SessionReportErrorInput,
  independentUse: string | null,
  growthStage: ReviewGrowthStage | null,
): SessionReportEvidenceStatus {
  if (growthStage === 'consolidating' || growthStage === 'transferred') return 'transferred'
  if (growthStage === 'independent' || growthStage === 'transfer_ready') return 'independent'
  if (error.resolved_in_session === true) return 'resolved'
  if (independentUse) return 'independent'
  if (error.noted_by_user === true) return 'resolved'
  return 'needs_review'
}

function buildNextAction(evidence: SessionReportEvidence[], mastery: SessionReportMastery): SessionReportNextAction {
  const pending = evidence.find(item => item.status === 'needs_review')
  if (pending) {
    return {
      kind: 'review',
      title: `优先温习：${pending.errorLabel}`,
      detail: '本轮记录了这类表达问题，但还没有看到后续独立复用的证据。先完成一次针对性温习，再换场景练习。',
      targetErrorId: pending.id,
    }
  }

  if (evidence.length > 0) {
    if (evidence.every(item => item.status === 'transferred')) {
      return {
        kind: 'continue',
        title: '继续自由表达',
        detail: '本轮已经获得新场景迁移证据。AI 会根据之后的真实表达再决定是否需要巩固，你也可以随时改聊别的话题。',
      }
    }
    return {
      kind: 'transfer',
      title: '换一个场景再用一次',
      detail: mastery.status === 'independent'
        ? '本轮已经看到独立复用证据，下一步是在不同话题中保持这个表达。'
        : '本轮问题已被标记处理，但还需要在新的语境里再次使用，才能确认迁移。',
    }
  }

  return {
    kind: 'continue',
    title: '继续输出完整句子',
    detail: '本轮没有记录到明确的纠错对比，暂不对掌握度下结论；下一轮继续表达，积累可核验的学习证据。',
  }
}

function buildMastery(evidence: SessionReportEvidence[]): SessionReportMastery {
  if (evidence.length === 0) {
    return {
      status: 'not_tested',
      label: '本轮未形成掌握度结论',
      detail: '没有找到本轮可核验的纠错记录，系统不会用一段泛化评价替代学习证据。',
    }
  }

  const independentCount = evidence.filter(item => item.status === 'independent').length
  const transferredCount = evidence.filter(item => item.status === 'transferred').length
  const resolvedCount = evidence.filter(item => item.status === 'resolved').length
  const pendingCount = evidence.filter(item => item.status === 'needs_review').length

  if (transferredCount === evidence.length) {
    return {
      status: 'transferred',
      label: '已有新场景迁移证据',
      detail: `本轮有 ${transferredCount} 条表达在无提示的新场景中自然出现。`,
    }
  }

  if (independentCount + transferredCount === evidence.length) {
    return {
      status: 'independent',
      label: '已有独立表达证据',
      detail: `本轮有 ${independentCount + transferredCount} 条表达在没有纠错提示时自然出现。`,
    }
  }

  if (pendingCount === evidence.length) {
    return {
      status: 'needs_review',
      label: '仍需针对性温习',
      detail: `记录到 ${pendingCount} 条问题，当前没有看到后续独立复用。`,
    }
  }

  if (resolvedCount > 0 && pendingCount === 0) {
    return {
      status: 'resolved',
      label: '已标记处理，等待迁移验证',
      detail: '系统已记录这些问题被处理，但“已处理”不等于已经能在新场景独立使用。',
    }
  }

  return {
    status: 'partial',
    label: '部分处理，仍有内容待复习',
    detail: `已有 ${independentCount + transferredCount + resolvedCount} 条记录被处理，另有 ${pendingCount} 条仍待复习。`,
  }
}

export function buildSessionReportFacts(input: {
  messages: SessionReportMessageInput[]
  errors: SessionReportErrorInput[]
}): SessionReportFacts {
  const visibleMessages = input.messages.filter(message => text(message.content) !== '[INIT_FREE_CONVERSATION]')
  const userMessages = visibleMessages.filter(message => message.role === 'user')
  const assistantMessages = visibleMessages.filter(message => message.role === 'assistant')
  const meaningfulUserMessages = userMessages.filter(message => isMeaningfulUserMessage(text(message.content)))

  const timestamps = visibleMessages
    .map(messageTime)
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b)
  const durationMs = timestamps.length > 1 ? timestamps[timestamps.length - 1] - timestamps[0] : 0
  const activeMinutes = durationMs > 0 ? Math.max(1, Math.round(durationMs / 60000)) : null

  const evidence = input.errors
    .map((error, index) => {
      const original = text(error.original_text)
      const corrected = text(error.corrected_text) || null
      if (!original) return null
      const reviewEvidence = parseReviewGrowthEvidence(error.review_evidence)
      const independentUse = reviewEvidence?.observedText || findIndependentUse(error, input.messages)
      return {
        id: text(error.id) || `session-error-${index + 1}`,
        errorType: text(error.error_type) || text(error.error_pattern) || 'expression-chinglish',
        errorLabel: getSessionReportErrorLabel(error.error_type || error.error_pattern),
        original,
        corrected,
        status: getEvidenceStatus(error, independentUse, reviewEvidence?.stage || null),
        independentUse,
        evidenceKind: reviewEvidence?.kind || null,
        growthStage: reviewEvidence?.stage || null,
        masteryLevel: reviewEvidence?.masteryLevel ?? null,
        createdAt: text(error.created_at) || null,
      } satisfies SessionReportEvidence
    })
    .filter((value): value is SessionReportEvidence => value !== null)
    .sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0
      return aTime - bTime
    })
    .slice(0, 8)

  const counts = new Map<string, number>()
  for (const item of evidence) counts.set(item.errorType, (counts.get(item.errorType) || 0) + 1)
  const primary = evidence
    .slice()
    .sort((a, b) => (counts.get(b.errorType) || 0) - (counts.get(a.errorType) || 0))[0]
  const coreIssue = primary
    ? {
        errorType: primary.errorType,
        errorLabel: primary.errorLabel,
        evidenceId: primary.id,
        original: primary.original,
        corrected: primary.corrected,
      }
    : null

  const mastery = buildMastery(evidence)
  const stats: SessionReportStats = {
    userTurns: meaningfulUserMessages.length,
    assistantTurns: assistantMessages.length,
    activeMinutes,
    errorsDetected: evidence.length,
    resolvedIssues: evidence.filter(item => item.status !== 'needs_review').length,
    independentUses: evidence.filter(item => item.status === 'independent').length,
    transferUses: evidence.filter(item => item.status === 'transferred').length,
  }

  return {
    stats,
    coreIssue,
    evidence,
    mastery,
    nextAction: buildNextAction(evidence, mastery),
    confidence: evidence.length > 0 && evidence.every(item => item.corrected) ? 'high' : evidence.length > 0 ? 'medium' : 'low',
  }
}

export function getFallbackNarrative(facts: SessionReportFacts): SessionReportNarrative {
  const issue = facts.coreIssue
  if (!issue) {
    return {
      title: '本轮表达记录',
      summary: '本轮没有记录到明确的纠错对比，系统暂不对你的掌握度或能力等级下结论。',
      insight: '我会继续输出完整句子，积累可以被核验的学习证据。',
      tags: ['表达练习', '证据积累'],
    }
  }

  const evidence = facts.evidence.find(item => item.id === issue.evidenceId)
  const comparison = issue.corrected
    ? `你写了“${issue.original}”，系统记录的修正是“${issue.corrected}”。`
    : `本轮记录到“${issue.original}”，但没有保存明确的修正句。`
  const statusTag = evidence?.status === 'transferred'
    ? '新场景迁移'
    : evidence?.status === 'independent'
      ? '独立表达'
      : evidence?.status === 'resolved'
        ? '正在内化'
        : '待温习'

  return {
    title: `本轮聚焦：${issue.errorLabel}`,
    summary: `本轮记录到 ${facts.evidence.filter(item => item.errorType === issue.errorType).length} 条${issue.errorLabel}相关表达。${comparison}`,
    insight: facts.nextAction.kind === 'review'
      ? `我会先复习“${issue.corrected || issue.original}”，再尝试在新场景里使用。`
      : `我会在下一个不同场景里再次使用“${issue.corrected || issue.original}”。`,
    tags: [issue.errorLabel, statusTag],
  }
}

export function parseSessionReportNarrative(value: unknown): SessionReportNarrative | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  const title = text(candidate.title)
  const summary = text(candidate.summary)
  const insight = text(candidate.insight)
  const tags = Array.isArray(candidate.tags)
    ? candidate.tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean).slice(0, 4)
    : []

  if (!title || !summary || !insight || tags.length === 0) return null
  return {
    title: title.slice(0, 120),
    summary: summary.slice(0, 800),
    insight: insight.slice(0, 300),
    tags,
  }
}

export function createSessionReport(input: {
  sessionId: string
  facts: SessionReportFacts
  narrative?: SessionReportNarrative | null
  generatedAt?: string
}): SessionReport {
  return {
    version: 1,
    sessionId: input.sessionId,
    generatedAt: input.generatedAt || new Date().toISOString(),
    ...input.facts,
    narrative: input.narrative || getFallbackNarrative(input.facts),
  }
}
