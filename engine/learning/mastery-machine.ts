// ============================================================
// Engine Layer: Mastery State Machine
//
// 确定性掌握状态追踪。基于可测试的规则，不使用 LLM 判断。
//
// 核心原则：
// - 无提示连续正确 3 次 → 初步标记为掌握
// - 使用完整答案后答对 → 不计为独立掌握
// - 同一知识点连续错误 2 次 → 进入针对性练习
// - 正确率过低时降低任务复杂度
// - 正确率稳定且无提示时提高难度
// - 已掌握内容按照固定间隔进行迁移复习
//
// 兼容现有 error_records.mastery_level (0-3):
//   0 = 未掌握 (不认识)
//   1 = 有印象 (初步接触)
//   2 = 基本掌握 (连续无提示正确 3 次)
//   3 = 稳定掌握 (迁移检查通过)
// ============================================================

// --- 掌握等级 (与 error_records.mastery_level 一致) ---

export type MasteryLevel = 0 | 1 | 2 | 3

export const MASTERY_LEVEL_LABELS: Record<MasteryLevel, string> = {
  0: '未掌握',
  1: '有印象',
  2: '基本掌握',
  3: '稳定掌握',
}

// --- 回答记录 ---

export interface AnswerRecord {
  /** 是否答对了 */
  correct: boolean
  /** 是否使用了提示 (hint level 0 = 无提示) */
  hintLevel: number
  /** 是否看到了完整答案后再回答 */
  sawFullAnswer: boolean
  /** 回答时间戳 */
  timestamp: string
}

// --- 掌握状态输入 ---

export interface MasteryInput {
  /** 当前掌握等级 */
  currentLevel: MasteryLevel
  /** 最近 N 次回答记录（按时间升序） */
  recentAnswers: AnswerRecord[]
  /** 是否通过了迁移检查 (新场景独立应用) */
  passedTransferCheck: boolean
  /** 连续正确次数（跨会话累计，仅无提示独立正确） */
  consecutiveIndependentCorrect: number
  /** 连续错误次数 */
  consecutiveErrors: number
}

// --- 掌握状态输出 ---

export interface MasteryOutput {
  /** 新的掌握等级 */
  newLevel: MasteryLevel
  /** 是否应该触发迁移检查 */
  shouldTransferCheck: boolean
  /** 是否应该降低难度 */
  shouldLowerDifficulty: boolean
  /** 是否应该提高难度 */
  shouldRaiseDifficulty: boolean
  /** 是否应该进入针对性练习 */
  shouldDeliberatePractice: boolean
  /** 决策原因（可解释） */
  reason: string
  /** 更新后的无提示连续正确次数 */
  newConsecutiveIndependentCorrect: number
  /** 更新后的连续错误次数 */
  newConsecutiveErrors: number
}

// --- 配置 ---

const MASTERY_CONFIG = {
  /** 无提示连续正确多少次可以升级 */
  independentCorrectThreshold: 3,
  /** 连续错误多少次触发针对性练习 */
  consecutiveErrorThreshold: 2,
  /** 连续错误多少次触发降级 */
  errorDowngradeThreshold: 3,
  /** 正确率低于多少触发降级 (0-1) */
  accuracyDowngradeThreshold: 0.4,
  /** 最近看多少次回答来评估正确率 */
  recentWindowSize: 5,
} as const

// --- 状态机 ---

/**
 * 根据回答记录和当前状态，计算新的掌握等级和建议动作。
 *
 * 这是纯函数 —— 相同输入总是产生相同输出。
 */
export function evaluateMastery(input: MasteryInput): MasteryOutput {
  let newLevel: MasteryLevel = input.currentLevel
  let shouldTransferCheck = false
  let shouldLowerDifficulty = false
  let shouldRaiseDifficulty = false
  let shouldDeliberatePractice = false
  const reasons: string[] = []

  // 重新计算连续无提示独立正确次数
  let consecutiveIndependentCorrect = 0
  // 从最近的回答开始反向遍历
  for (let i = input.recentAnswers.length - 1; i >= 0; i--) {
    const a = input.recentAnswers[i]
    if (a.correct && a.hintLevel === 0 && !a.sawFullAnswer) {
      consecutiveIndependentCorrect++
    } else {
      break // 中断即不连续
    }
  }

  // 重新计算连续错误次数
  let consecutiveErrors = 0
  for (let i = input.recentAnswers.length - 1; i >= 0; i--) {
    const a = input.recentAnswers[i]
    if (!a.correct) {
      consecutiveErrors++
    } else {
      break
    }
  }

  // 计算最近窗口的正确率
  const recentWindow = input.recentAnswers.slice(-MASTERY_CONFIG.recentWindowSize)
  const correctCount = recentWindow.filter(a => a.correct).length
  const accuracy = recentWindow.length > 0 ? correctCount / recentWindow.length : 1

  // 计算无提示正确率（最近窗口中）
  const noHintCorrectCount = recentWindow.filter(a => a.correct && a.hintLevel === 0 && !a.sawFullAnswer).length
  const independentAccuracy = recentWindow.length > 0 ? noHintCorrectCount / recentWindow.length : 1

  // ---- 升级逻辑 ----

  // 连续无提示独立正确达到阈值 → 升级
  if (consecutiveIndependentCorrect >= MASTERY_CONFIG.independentCorrectThreshold) {
    if (input.currentLevel === 0) {
      newLevel = 1
      reasons.push(`连续 ${consecutiveIndependentCorrect} 次无提示独立正确，从"未掌握"升级为"有印象"`)
    } else if (input.currentLevel === 1) {
      newLevel = 2
      reasons.push(`连续 ${consecutiveIndependentCorrect} 次无提示独立正确，从"有印象"升级为"基本掌握"`)
    } else if (input.currentLevel === 2 && input.passedTransferCheck) {
      newLevel = 3
      reasons.push('通过迁移检查，升级为"稳定掌握"')
    }
  }

  // 无提示独立正确率稳定且高 → 建议提高难度
  if (independentAccuracy >= 0.8 && input.currentLevel >= 1) {
    shouldRaiseDifficulty = true
    reasons.push('无提示独立正确率稳定，建议提高难度')
  }

  // 掌握等级 ≥ 2 且超过 3 次交互 → 建议迁移检查
  if (input.currentLevel >= 2 && !input.passedTransferCheck && input.recentAnswers.length >= 3) {
    shouldTransferCheck = true
    reasons.push('基本掌握，建议进入新场景迁移检查')
  }

  // ---- 降级逻辑 ----

  // 连续错误达到阈值 → 降级
  if (consecutiveErrors >= MASTERY_CONFIG.errorDowngradeThreshold) {
    if (input.currentLevel >= 2) {
      newLevel = (input.currentLevel - 1) as MasteryLevel
      reasons.push(`连续 ${consecutiveErrors} 次错误，降级`)
    }
    shouldDeliberatePractice = true
    shouldLowerDifficulty = true
    reasons.push('触发针对性练习和难度降低')
  }
  // 连续错误 2 次 → 针对性练习（不降级）
  else if (consecutiveErrors >= MASTERY_CONFIG.consecutiveErrorThreshold) {
    shouldDeliberatePractice = true
    reasons.push(`连续 ${consecutiveErrors} 次错误，建议针对性练习`)
  }

  // 正确率过低 → 降级 + 降低难度
  if (accuracy < MASTERY_CONFIG.accuracyDowngradeThreshold && input.recentAnswers.length >= MASTERY_CONFIG.recentWindowSize) {
    if (input.currentLevel >= 1) {
      newLevel = Math.max(0, input.currentLevel - 1) as MasteryLevel
      reasons.push(`最近 ${MASTERY_CONFIG.recentWindowSize} 次正确率 ${Math.round(accuracy * 100)}% 低于阈值，降级`)
    }
    shouldLowerDifficulty = true
    reasons.push('正确率过低，建议降低任务复杂度')
  }

  // ---- 特殊情况 ----

  // 最近一次使用了完整答案 → 该题不计入掌握，但也不降级
  const lastAnswer = input.recentAnswers[input.recentAnswers.length - 1]
  if (lastAnswer && lastAnswer.sawFullAnswer && lastAnswer.correct) {
    reasons.push('本次使用了完整答案，不计为独立掌握')
    // 不改变等级，但独立正确计数可能已重置（因为 sawFullAnswer 中断了连续）
  }

  // 如果没有任何变化，维持原状
  if (reasons.length === 0) {
    reasons.push('维持当前掌握状态')
  }

  return {
    newLevel,
    shouldTransferCheck,
    shouldLowerDifficulty,
    shouldRaiseDifficulty,
    shouldDeliberatePractice,
    reason: reasons.join('。'),
    newConsecutiveIndependentCorrect: consecutiveIndependentCorrect,
    newConsecutiveErrors: consecutiveErrors,
  }
}

/**
 * 将掌握等级映射为间隔复习天数。
 * 与 lib/review/state.ts 的 nextReviewIntervalDays 保持一致。
 */
export function masteryReviewIntervalDays(level: MasteryLevel): number {
  switch (level) {
    case 0: return 0  // 当天
    case 1: return 1  // 明天
    case 2: return 3  // 3 天后
    case 3: return 7  // 7 天后
  }
}

/**
 * 计算下一次复习时间。
 */
export function computeNextReviewAt(level: MasteryLevel): string {
  const days = masteryReviewIntervalDays(level)
  const next = new Date()
  next.setDate(next.getDate() + days)
  return next.toISOString()
}

/**
 * 判断是否已稳定掌握（不再需要主动复习）。
 */
export function isFullyMastered(level: MasteryLevel): boolean {
  return level >= 3
}
