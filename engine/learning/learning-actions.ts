// ============================================================
// Engine Layer: Learning Actions (调度层固定枚举)
//
// 系统允许的教学行为。LLM 只能在这个有限集合内建议，
// 最终决策由代码层规则系统和用户输入共同确定。
//
// 原则：不让 LLM 自由决定"下一步做什么"。
// ============================================================

/**
 * 学习动作枚举 —— 调度层的所有合法选项。
 *
 * 使用方式：
 * 1. 调度引擎（recommendation-engine）根据用户数据选择一个 action
 * 2. 可选地让 LLM 在允许的 action 范围内提供建议
 * 3. 代码层对 LLM 建议进行校验，不合法则回退到引擎默认
 */
export const LEARNING_ACTIONS = [
  'CONTINUE_CURRENT', // 继续当前知识点（同主题深化）
  'REVIEW_WEAK_POINT', // 复习历史薄弱点
  'LOWER_DIFFICULTY', // 降低任务复杂度
  'RAISE_DIFFICULTY', // 提高任务难度
  'COMPREHENSIBLE_INPUT', // 提供可理解输入（展示、示范）
  'GUIDED_OUTPUT', // 引导式输出（Michel Thomas 式提问）
  'MASTERY_CHECK', // 掌握检查（迁移场景验证）
  'DELIBERATE_PRACTICE', // 刻意练习（针对薄弱点的密集训练）
  'SESSION_SUMMARY', // 结束会话并生成总结
  'NEW_TOPIC', // 进入新知识点
  'FREE_CONVERSATION', // 自由对话（维持语感）
] as const

export type LearningAction = (typeof LEARNING_ACTIONS)[number]

/** 每个 action 的中文标签（用于 UI 展示） */
export const LEARNING_ACTION_LABELS: Record<LearningAction, string> = {
  CONTINUE_CURRENT: '继续当前练习',
  REVIEW_WEAK_POINT: '复习薄弱点',
  LOWER_DIFFICULTY: '降低难度',
  RAISE_DIFFICULTY: '提高难度',
  COMPREHENSIBLE_INPUT: '可理解输入',
  GUIDED_OUTPUT: '引导式输出',
  MASTERY_CHECK: '掌握检查',
  DELIBERATE_PRACTICE: '刻意练习',
  SESSION_SUMMARY: '结束并总结',
  NEW_TOPIC: '新知识点',
  FREE_CONVERSATION: '自由对话',
}

/** 每个 action 的简短描述（用于推荐理由） */
export const LEARNING_ACTION_DESCRIPTIONS: Record<LearningAction, string> = {
  CONTINUE_CURRENT: '当前知识点仍需巩固，建议继续练习',
  REVIEW_WEAK_POINT: '检测到历史薄弱点需要复习',
  LOWER_DIFFICULTY: '当前难度偏高，降低任务复杂度以确保成功体验',
  RAISE_DIFFICULTY: '当前正确率稳定，适度提高挑战',
  COMPREHENSIBLE_INPUT: '先提供理解材料，建立认知基础',
  GUIDED_OUTPUT: '通过引导式提问帮助用户独立构造句子',
  MASTERY_CHECK: '通过新场景验证是否真正掌握',
  DELIBERATE_PRACTICE: '针对反复出现的错误进行密集训练',
  SESSION_SUMMARY: '本次学习已达合理时长，建议总结归档',
  NEW_TOPIC: '当前知识点已掌握，可以进入新话题',
  FREE_CONVERSATION: '保持语感的轻松对话',
}

/**
 * 将 LLM 返回的 suggestedAction 字符串规范化为 LearningAction。
 * 不合法值返回 null —— 调用方应回退到代码层默认值。
 */
export function normalizeLearningAction(raw: string | null | undefined): LearningAction | null {
  if (!raw) return null
  const upper = raw.trim().toUpperCase()
  const found = LEARNING_ACTIONS.find(a => a === upper)
  return found ?? null
}

/**
 * 判断一个 action 是否为需要 LLM 生成内容的动作。
 * 有些动作（如 SESSION_SUMMARY）是可选的 LLM 调用。
 */
export function isContentGenerationAction(action: LearningAction): boolean {
  switch (action) {
    case 'COMPREHENSIBLE_INPUT':
    case 'GUIDED_OUTPUT':
    case 'MASTERY_CHECK':
    case 'DELIBERATE_PRACTICE':
    case 'FREE_CONVERSATION':
    case 'CONTINUE_CURRENT':
    case 'REVIEW_WEAK_POINT':
      return true
    case 'LOWER_DIFFICULTY':
    case 'RAISE_DIFFICULTY':
    case 'SESSION_SUMMARY':
    case 'NEW_TOPIC':
      return false // 这些是调度决策，不需要额外 LLM 内容生成
  }
}
