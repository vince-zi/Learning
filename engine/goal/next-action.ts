// ============================================================
// Engine Layer: Next Action — 下一步行动决策器
// 需求3：用户"不知道干什么"时，系统替他决定唯一一件事。
//
// 决策优先级（命中即止，不继续往下算）：
//   1. committed_task   已承诺任务 — 用户自己主动选定的任务
//      （专项训练模式；目前无数据源，接口预留）
//   2. pending_review   待巩固错题 — 错题本里未走完消灭流程的错误
//   3. pending_node     待解锁新节点 — 星图上符合 ZPD 的下一个节点
//
// 命名与优先级按需求文档，禁止自行改动。
// ============================================================

export type NextActionSection = 'practice' | 'review' | 'discovery'

export interface NextAction {
  section: NextActionSection
  title: string       // 动作名
  subtitle: string    // 具体内容
  cta: string         // 按钮文案
}

export interface CommittedTask {
  title: string
  subtitle?: string
  section?: NextActionSection
}

export interface NextActionInput {
  /** 已承诺任务（用户自选）。当前无专项训练功能 → 恒为 null，接口预留。 */
  committedTask?: CommittedTask | null
  /** 错题本未消灭的错误数（noted_by_user = false） */
  pendingReviewCount: number
  /** 星图上下一个符合 ZPD 的节点 */
  pendingNode?: { nodeId: string; label: string } | null
}

/**
 * 决定唯一一个"下一步"。
 * committed_task > pending_review > pending_node，全部为空时给兜底动作。
 */
export function decideNextAction(input: NextActionInput): NextAction {
  // 1. 已承诺任务 — 永远优先（接口预留，等"自选任务"功能上线）
  if (input.committedTask) {
    return {
      section: input.committedTask.section ?? 'practice',
      title: input.committedTask.title,
      subtitle: input.committedTask.subtitle ?? '继续你选的那个话题',
      cta: '继续',
    }
  }

  // 2. 待巩固错题 — 上次没聊顺的地方
  if ((input.pendingReviewCount ?? 0) > 0) {
    return {
      section: 'review',
      title: '上次有几个地方没聊顺',
      subtitle: `再聊聊，${input.pendingReviewCount} 个小点顺一遍`,
      cta: '去聊聊',
    }
  }

  // 3. 待解锁新节点 — 下一个自然话题
  if (input.pendingNode) {
    return {
      section: 'practice',
      title: '想聊聊新话题吗',
      subtitle: `比如「${input.pendingNode.label}」`,
      cta: '去聊聊',
    }
  }

  // 兜底：全部干净 → 随便聊聊
  return {
    section: 'practice',
    title: '随便聊聊',
    subtitle: '想到什么说什么，找找感觉',
    cta: '去聊聊',
  }
}
