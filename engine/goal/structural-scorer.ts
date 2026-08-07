// ============================================================
// Engine Layer: Structural Scorer
// 验收层 — 本地结构检验（免费、即时、确定性）
//
// 双重验收的第一半：句数 / 字数 / 信息点覆盖。
// 第二半（质量分）复用 english-error-classifier 的诊断结果。
// ============================================================

import type { EnglishDiagnosisResult } from '../../core/models/learner'

/** 每个英语节点的"必答信息点"关键词（命中任一点得 1 分） */
export const NODE_INFO_POINTS: Record<string, string[]> = {
  'self-intro': ['name', 'call', 'from', 'live', 'work', 'study', 'student', 'engineer', 'like', 'hobby', 'interest', 'years'],
  'daily-routine': ['get up', 'wake up', 'breakfast', 'work', 'study', 'lunch', 'dinner', 'evening', 'night', 'sleep', 'morning', 'afternoon'],
  'likes-dislikes': ['like', 'love', 'enjoy', 'hate', 'don\'t like', 'dislike', 'favorite', 'prefer', 'fan'],
  'everyday-situations': ['buy', 'shop', 'order', 'pay', 'ask', 'where', 'how much', 'help', 'need', 'want', 'take', 'get'],
  'question-asking': ['what', 'where', 'when', 'why', 'who', 'how', 'which', 'can you', 'do you', 'could'],
  'opinion-expression': ['think', 'believe', 'opinion', 'in my view', 'feel that', 'personally', 'agree', 'disagree'],
  'comparing-discussing': ['than', 'compared', 'both', 'either', 'similar', 'different', 'while', 'whereas', 'however', 'more', 'less'],
  'storytelling': ['then', 'after', 'before', 'first', 'next', 'finally', 'happened', 'was', 'went', 'saw', 'suddenly'],
  'abstract-thinking': ['if', 'would', 'could', 'might', 'imagine', 'suppose', 'meaning', 'society', 'future', 'concept'],
}

/** 无图谱节点的兜底信息点（按句子长度评估） */
const FALLBACK_INFO_POINTS = ['i', 'my', 'we', 'they', 'the', 'a', 'is', 'are']

/**
 * 统计英文句子数（按 . ! ? 切分，忽略空串）
 */
export function countEnglishSentences(text: string): number {
  if (!text || !text.trim()) return 0
  return text.split(/[.!?]+/).filter(s => s.trim().length > 0).length
}

/** 统计英文单词数 */
export function countEnglishWords(text: string): number {
  if (!text || !text.trim()) return 0
  const english = text.replace(/[一-龥]/g, ' ')
  return english.split(/\s+/).filter(w => /[a-zA-Z]{2,}/.test(w)).length
}

/**
 * 结构分 0-1：信息点覆盖 0.5 + 句数 0.3 + 字数 0.2
 * - 信息点：命中节点要求的表达要素（自我介绍 = 名字/工作/兴趣...）
 * - 句数：≥3 句满分，≥2 句 0.7，1 句 0.4
 * - 字数：≥40 词满分，≥15 词 0.7，≥5 词 0.4
 */
export function scoreStructural(userText: string, nodeId?: string): number {
  const text = (userText || '').trim()
  if (!text) return 0

  const points = (nodeId && NODE_INFO_POINTS[nodeId]) || FALLBACK_INFO_POINTS
  const lower = text.toLowerCase()
  const hitCount = points.filter(p => lower.includes(p)).length
  const infoScore = Math.min(1, hitCount / Math.min(points.length, 4))

  const sentenceCount = countEnglishSentences(text)
  const sentenceScore = sentenceCount >= 3 ? 1 : sentenceCount === 2 ? 0.7 : sentenceCount === 1 ? 0.4 : 0

  const wordCount = countEnglishWords(text)
  const wordScore = wordCount >= 40 ? 1 : wordCount >= 15 ? 0.7 : wordCount >= 5 ? 0.4 : 0

  return Math.round((infoScore * 0.5 + sentenceScore * 0.3 + wordScore * 0.2) * 100) / 100
}

/**
 * 质量分 0-1：由本地诊断结果合成（准确度 0.5 + 流利度 0.3 + 复杂度 0.2）
 * 这是双重验收的 LLM/诊断边界落点 — 诊断引擎已有完整实现
 */
export function qualityScoreFromDiagnosis(diagnosis: EnglishDiagnosisResult): number {
  return Math.round(
    (diagnosis.accuracyScore * 0.5 +
      diagnosis.fluencyScore * 0.3 +
      diagnosis.complexityScore * 0.2) * 100
  ) / 100
}
