// ============================================================
// Interface Layer: Tutor Response Schema (Zod Validated)
//
// 定义 LLM 回复的标准结构。将现有的正则标签提取
// （[CORRECTED:], [HINT:], [SCENARIO:], [MEMORY:], etc.）
// 统一为类型安全的 Zod schema。
//
// 使用方式：
// 1. LLM 回复原文 → parseTutorResponse() 解析为结构化对象
// 2. 未通过 Zod 校验的字段 → 降级为 null，不影响主流程
// 3. 学习引擎根据结构化字段做后续决策
// ============================================================

import { z } from 'zod'

// ============================================================
// 基础标签 Schema
// ============================================================

/** 纠正后的句子标签 */
export const CORRECTED_TAG_SCHEMA = z.object({
  type: z.literal('corrected'),
  /** 完整纠正后的英文句子 */
  text: z.string().min(1),
})

/** 语法提示标签 */
export const HINT_TAG_SCHEMA = z.object({
  type: z.literal('hint'),
  /** 语法解释文字（中/英取决于模式） */
  text: z.string().min(1),
})

/** 场景迁移标签 */
export const SCENARIO_TAG_SCHEMA = z.object({
  type: z.literal('scenario'),
  /** 中文场景描述 */
  chinese: z.string().min(1),
  /** 对应的英文正确翻译 */
  english: z.string().min(1),
})

/** 记忆存储标签 */
export const MEMORY_TAG_SCHEMA = z.object({
  type: z.literal('memory'),
  /** 要存储的键值对 */
  facts: z.record(z.string(), z.string()),
})

/** 错误已解决标签 */
export const RESOLVED_TAG_SCHEMA = z.object({
  type: z.literal('resolved'),
  /** 被解决的原错误文本 */
  originalText: z.string().min(1),
})

/** 弱点已掌握标签 */
export const MASTERED_TAG_SCHEMA = z.object({
  type: z.literal('mastered'),
  /** 被掌握的弱点名称 */
  friendlyName: z.string().min(1),
})

/** 挑战任务结构 */
export const CHALLENGE_TASK_SCHEMA = z.object({
  /** 任务指令 */
  instruction: z.string().min(1),
})

// ============================================================
// 完整的 Tutor 回复 Schema
// ============================================================

export const TUTOR_RESPONSE_SCHEMA = z.object({
  /** 正常对话回复正文（去除所有标签后的纯文本） */
  normalReply: z.string(),

  /** 挑战任务（如果 LLM 发出了挑战） */
  challengeTask: CHALLENGE_TASK_SCHEMA.nullable(),

  /** 是否有语言选择提示 */
  showChooseLang: z.boolean(),

  // --- 英语纠错相关标签 ---

  /** 纠正后的句子 */
  corrected: CORRECTED_TAG_SCHEMA.nullable(),

  /** 语法提示 */
  hint: HINT_TAG_SCHEMA.nullable(),

  /** 场景迁移挑战 */
  scenario: SCENARIO_TAG_SCHEMA.nullable(),

  /** 记忆事实 */
  memory: MEMORY_TAG_SCHEMA.nullable(),

  /** 错误已解决 */
  resolved: RESOLVED_TAG_SCHEMA.nullable(),

  /** 弱点已掌握 */
  mastered: MASTERED_TAG_SCHEMA.nullable(),

  /** 原始未经解析的全文 */
  raw: z.string(),
})

export type TutorResponse = z.infer<typeof TUTOR_RESPONSE_SCHEMA>

// ============================================================
// 标签提取正则（保持与现有 LLM 输出兼容）
// ============================================================

const RE_CORRECTED = /\[CORRECTED:\s*([^\]]+)\]/i
const RE_HINT = /\[HINT:\s*([^\]]+)\]/i
const RE_SCENARIO = /\[SCENARIO:\s*([^|]+)\s*\|\s*([^\]]+)\]/i
const RE_MEMORY = /\[MEMORY:\s*(\{[^}]+\})\]/i
const RE_RESOLVED = /\[RESOLVED:\s*([^\]]+)\]/i
const RE_MASTERED = /\[MASTERED:\s*([^\]]+)\]/i
const RE_CHOOSE_LANG = /\[CHOOSE_LANG\]/i

// ============================================================
// 解析函数
// ============================================================

/**
 * 从 LLM 回复文本中解析出结构化的 TutorResponse。
 *
 * 解析策略：
 * - 所有标签都是可选的
 * - 标签解析失败时对应字段为 null（不抛异常）
 * - normalReply 是去除所有标签后的正文
 * - challengeTask 从 [Normal Reply] / [Challenge Task] 分段中提取
 *
 * @param rawText - LLM 返回的原始文本
 * @returns 结构化的 TutorResponse
 */
export function parseTutorResponse(rawText: string): TutorResponse {
  const text = rawText.trim()

  // --- Challenge Task 分段 ---
  let normalReplyText = text
  let challengeTask: TutorResponse['challengeTask'] = null

  const challengeSplit = text.split(/\[Challenge Task\]/i)
  if (challengeSplit.length === 2) {
    // 有 [Normal Reply] 和 [Challenge Task] 两段
    const normalPart = challengeSplit[0].replace(/\[Normal Reply\]/i, '').trim()
    const challengePart = challengeSplit[1].trim()

    normalReplyText = normalPart
    challengeTask = { instruction: challengePart }
  } else {
    // 没有分段标记，整个文本就是正文
    normalReplyText = text
  }

  // --- 提取各标签 ---
  const corrected = extractCorrected(normalReplyText)
  const hint = extractHint(normalReplyText)
  const scenario = extractScenario(normalReplyText)
  const memory = extractMemory(normalReplyText)
  const resolved = extractResolved(normalReplyText)
  const mastered = extractMastered(normalReplyText)
  const showChooseLang = RE_CHOOSE_LANG.test(normalReplyText)

  // 从正文中移除所有标签
  let cleanReply = normalReplyText
    .replace(RE_CORRECTED, '')
    .replace(RE_HINT, '')
    .replace(RE_SCENARIO, '')
    .replace(RE_MEMORY, '')
    .replace(RE_RESOLVED, '')
    .replace(RE_MASTERED, '')
    .replace(RE_CHOOSE_LANG, '')
    .replace(/\[Normal Reply\]/i, '')
    .replace(/\n{3,}/g, '\n\n') // 压缩多余空行
    .trim()

  const result: TutorResponse = {
    normalReply: cleanReply,
    challengeTask,
    showChooseLang,
    corrected,
    hint,
    scenario,
    memory,
    resolved,
    mastered,
    raw: rawText,
  }

  // Zod 校验（降级策略：校验失败不抛异常，返回已解析的结果）
  const parsed = TUTOR_RESPONSE_SCHEMA.safeParse(result)
  if (!parsed.success) {
    console.warn('[parseTutorResponse] Zod validation warning (using best-effort result):',
      parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; '))
  }

  return parsed.success ? parsed.data : result
}

// --- 私有提取函数 ---

function extractCorrected(text: string): TutorResponse['corrected'] {
  const m = text.match(RE_CORRECTED)
  if (!m?.[1]) return null
  const correctedText = m[1].trim()
  if (!correctedText) return null
  return { type: 'corrected', text: correctedText }
}

function extractHint(text: string): TutorResponse['hint'] {
  const m = text.match(RE_HINT)
  if (!m?.[1]) return null
  const hintText = m[1].trim()
  if (!hintText) return null
  return { type: 'hint', text: hintText }
}

function extractScenario(text: string): TutorResponse['scenario'] {
  const m = text.match(RE_SCENARIO)
  if (!m?.[1] || !m?.[2]) return null
  const chinese = m[1].trim()
  const english = m[2].trim()
  if (!chinese || !english) return null
  return { type: 'scenario', chinese, english }
}

function extractMemory(text: string): TutorResponse['memory'] {
  const m = text.match(RE_MEMORY)
  if (!m?.[1]) return null
  try {
    const facts = JSON.parse(m[1].trim())
    if (typeof facts === 'object' && facts !== null && !Array.isArray(facts)) {
      // Ensure all values are strings
      const stringFacts: Record<string, string> = {}
      for (const [k, v] of Object.entries(facts)) {
        stringFacts[k] = String(v)
      }
      return { type: 'memory', facts: stringFacts }
    }
  } catch {
    // JSON parse failed for memory tag
  }
  return null
}

function extractResolved(text: string): TutorResponse['resolved'] {
  const m = text.match(RE_RESOLVED)
  if (!m?.[1]) return null
  const originalText = m[1].trim()
  if (!originalText) return null
  return { type: 'resolved', originalText }
}

function extractMastered(text: string): TutorResponse['mastered'] {
  const m = text.match(RE_MASTERED)
  if (!m?.[1]) return null
  const friendlyName = m[1].trim()
  if (!friendlyName) return null
  return { type: 'mastered', friendlyName }
}

// ============================================================
// 便捷方法
// ============================================================

/**
 * 判断 Tutor 回复中是否包含对用户的纠错。
 */
export function hasCorrection(response: TutorResponse): boolean {
  return response.corrected !== null
}

/**
 * 判断用户刚才的表达是否需要关注（有纠错或提示）。
 */
export function hasFeedback(response: TutorResponse): boolean {
  return response.corrected !== null || response.hint !== null
}

/**
 * 判断是否有待处理的迁移检查。
 */
export function hasScenarioChallenge(response: TutorResponse): boolean {
  return response.scenario !== null
}

/**
 * 判断是否发现新的记忆事实需要持久化。
 */
export function hasNewMemory(response: TutorResponse): boolean {
  return response.memory !== null && Object.keys(response.memory.facts).length > 0
}

/**
 * 返回用于展示给用户的纯文本回复（不含任何标签和挑战任务）。
 */
export function getDisplayText(response: TutorResponse): string {
  return response.normalReply
}
