// ============================================================
// Engine Layer: Celebrations — 模式追踪引擎（正反馈/复发/记忆回放）
//
// 本质：过去的痛点 × 现在的证据 × 合适的时机 = 一句让人开心的实话
// 两个方向，同一个数据源（error_records）：
//   正向：高频错误连续未犯 → 彩蛋（对话中独立气泡）
//   负向：已庆祝类型再次出现 → 复发标记（对话中不提示，错题本独档）
// 第三类：系统记忆回放（learning_context_kv，话题相关时提起）
// ============================================================

// 记忆 KV 的最小形状（与 lib/server/learner-memory 的 LearnerMemoryKv 兼容）
export interface MemoryEntryLike {
  val?: string
  t?: number
}
export type MemoryKvLike = Record<string, MemoryEntryLike | string | unknown>

export const CELEBRATION_CONFIG = {
  minFrequency: 3,        // 同类型出现 ≥3 次 = 真·习惯性错误
  cleanSessionWindow: 3,  // 连续 3 次会话未犯 = 进步证据
  maxExamples: 2,         // 彩蛋展示的历史例句数
} as const

export interface ErrorRecordInput {
  id: string
  sessionId?: string | null
  errorType: string
  originalText: string
  createdAt: string
  celebratedAt?: string | null
  regressedAt?: string | null
}

export interface CelebrationCandidate {
  errorType: string
  examples: string[]
  cleanSessions: number
}

/**
 * 正向：进步检测。
 * 规则（全部命中才返回）：
 *   ① 同类型错误 ≥3 次（真习惯）
 *   ② 该类型从未庆祝过（去重）
 *   ③ 最近 cleanSessionWindow 次完成会话里都没有该类型错误
 * 多个候选时取：频率最高、且最久没犯的优先。
 */
export function findCelebrationCandidate(input: {
  records: ErrorRecordInput[]
  recentSessionIds: string[]   // 最近完成会话 id（按完成时间倒序，前 N 个）
  minFrequency?: number
}): CelebrationCandidate | null {
  const minFreq = input.minFrequency ?? CELEBRATION_CONFIG.minFrequency
  const recent = new Set(input.recentSessionIds)

  // 按类型聚合
  const byType = new Map<string, ErrorRecordInput[]>()
  for (const r of input.records) {
    if (!byType.has(r.errorType)) byType.set(r.errorType, [])
    byType.get(r.errorType)!.push(r)
  }

  const candidates: Array<{ type: string; examples: string[]; lastErrorAt: number; freq: number; clean: number }> = []
  for (const [type, rows] of byType) {
    if (rows.length < minFreq) continue                    // ① 频率不足
    if (rows.some(r => r.celebratedAt)) continue           // ② 已庆祝过
    const inRecent = rows.filter(r => r.sessionId && recent.has(r.sessionId))
    const clean = recent.size - new Set(inRecent.map(r => r.sessionId)).size
    if (clean < CELEBRATION_CONFIG.cleanSessionWindow) continue  // ③ 最近会话还在犯
    candidates.push({
      type,
      examples: rows
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(-CELEBRATION_CONFIG.maxExamples)
        .map(r => r.originalText),
      lastErrorAt: Math.max(...rows.map(r => new Date(r.createdAt).getTime())),
      freq: rows.length,
      clean,
    })
  }

  if (candidates.length === 0) return null

  // 优先：频率最高；同频率取最久未犯
  candidates.sort((a, b) => b.freq - a.freq || a.lastErrorAt - b.lastErrorAt)
  const top = candidates[0]
  return { errorType: top.type, examples: top.examples, cleanSessions: top.clean }
}

/**
 * 负向：复发检测。
 * 已庆祝（确认改掉）的类型再次出现 → 标记复发。
 * 对话中不提示；错题本顶部"旧习惯复发"独档展示。
 */
export function detectRegression(input: {
  records: ErrorRecordInput[]
  newlyErrorType: string
}): ErrorRecordInput | null {
  const celebrated = input.records
    .filter(r => r.errorType === input.newlyErrorType && r.celebratedAt && !r.regressedAt)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
  return celebrated[0] ?? null
}

/**
 * 记忆回放：系统记忆里的用户事实，话题相关时自然提起。
 * 规则：记忆 value 中的英文词（>3 字母）命中用户消息 → 回放该条。
 * 一次最多返回一条（稳定键优先）。
 */
export function pickMemoryRecall(input: {
  memoryKv: MemoryKvLike
  userMessage: string
}): { key: string; value: string } | null {
  const messageLower = (input.userMessage || '').toLowerCase()
  const candidates: Array<{ key: string; value: string }> = []

  for (const [key, raw] of Object.entries(input.memoryKv || {})) {
    if (!raw) continue
    const value = typeof raw === 'string' ? raw : (raw as { val?: string }).val
    if (!value || value.length < 2) continue

    // 提取 value 中的英文关键词（≥3 字母，cat/dog 这类核心词也算）
    const keywords = value
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3)
    if (keywords.length === 0) continue

    if (keywords.some(k => messageLower.includes(k))) {
      candidates.push({ key, value })
    }
  }

  if (candidates.length === 0) return null
  // 稳定键（长期记忆）优先
  const stable = candidates.find(c => /^(name|job|location|from|pet|hobby|likes|works_as|studies)/.test(c.key))
  return stable ?? candidates[0]
}
