// ============================================================
// Engine Layer: Commitment Builder
// 每日承诺组装 — 一天只承诺一件事集合，必可完成
//
// 任务构成：
//   复习预热（间隔队列到期项，占 40% 配额）+ 新知会话（ZPD 首候选，引导问题）+ 开口产出
// 所有 prompt 来自知识图谱的发现路径模板，本地确定性，不依赖 LLM。
// ============================================================

import type { DailyCommitment, CommitmentTask, GoalPeriod, ReviewScheduleItem } from '../../core/models/goal'
import type { KnowledgeGraph, KnowledgeNode } from '../../core/knowledge-graph/graph-types'
import { toDateStr } from './date-utils'

/** 英语节点 → 中文名（与 lib/learning/english-star-map 的 9 节点一致） */
export const NODE_LABELS: Record<string, string> = {
  'self-intro': '自我介绍',
  'daily-routine': '日常起居',
  'likes-dislikes': '兴趣情感',
  'everyday-situations': '日常口语',
  'question-asking': '提问交流',
  'opinion-expression': '观点表达',
  'comparing-discussing': '对比讨论',
  'storytelling': '故事叙事',
  'abstract-thinking': '抽象思维',
}

export function nodeLabel(nodeId: string): string {
  return NODE_LABELS[nodeId] ?? nodeId
}

/** 复习提示模板（间隔重复用） */
export function reviewPromptFor(nodeId: string): string {
  return `上次聊过「${nodeLabel(nodeId)}」，用英语再顺一遍，说 3-5 句话就行。`
}

/** 新知引导问题：优先取图谱发现路径第一个问题模板，缺省回退 */
export function questionPromptFor(node: KnowledgeNode | undefined, nodeId: string): string {
  const firstQuestion = node?.discoveryPath?.phases?.[0]?.questions?.[0]?.template
  if (firstQuestion) return firstQuestion
  return `想聊聊「${nodeLabel(nodeId)}」吗？随便说，想到什么说什么。`
}

/** 输出任务提示（每天必有） */
export function outputPromptFor(nodeId: string): string {
  return `用英语自然说说「${nodeLabel(nodeId)}」，说几句都行，不着急。`
}

export interface BuildCommitmentInput {
  period: GoalPeriod
  dueReviews: ReviewScheduleItem[]      // 到期的复习项
  graph: KnowledgeGraph                 // 用于取问题模板
  zpdCandidates: KnowledgeNode[]        // 当前可学节点（未完成）
  now: Date
  commitmentId?: string
}

/**
 * 组装今日承诺。
 * - 复习任务数 = min(到期项数, max(1, 复习配额 ÷ 8))
 * - 新知任务 = ZPD 首候选（无候选时只做复习+产出）
 * - 输出任务 = 始终存在（口语产出是英语学习的进度单位）
 */
export function buildDailyCommitment(input: BuildCommitmentInput): DailyCommitment {
  const { period, dueReviews, graph, zpdCandidates, now } = input
  const reviewMinutes = period.dailyQuota.reviewMinutes
  const newMinutes = period.dailyQuota.newMinutes

  const tasks: CommitmentTask[] = []

  // 1. 复习预热（40% 配额）
  const reviewTaskCount = dueReviews.length > 0
    ? Math.min(dueReviews.length, Math.max(1, Math.floor(reviewMinutes / 8)))
    : 0
  for (const item of dueReviews.slice(0, reviewTaskCount)) {
    tasks.push({
      type: 'review',
      nodeId: item.nodeId,
      title: `聊聊 · ${nodeLabel(item.nodeId)}`,
      description: `上次学的，再顺一遍`,
      prompt: reviewPromptFor(item.nodeId),
      expectedMinutes: 8,
    })
  }

  // 2. 新知会话（60% 配额；无到期复习时吃满全部配额剩余，保证任务总时长 = 承诺时长）
  const targetNode = zpdCandidates[0]
  if (targetNode) {
    const graphNode = graph.nodes.get(targetNode.id)
    const unusedReviewMinutes = reviewTaskCount === 0 ? reviewMinutes : 0
    tasks.push({
      type: 'new_questions',
      nodeId: targetNode.id,
      title: `聊聊 · ${nodeLabel(targetNode.id)}`,
      description: `随便聊，边聊边会`,
      prompt: questionPromptFor(graphNode, targetNode.id),
      expectedMinutes: Math.max(8, newMinutes - 4 + unusedReviewMinutes),
    })
  }

  // 3. 自然说说（每天必有 — 进度单位）
  tasks.push({
    type: 'output',
    nodeId: targetNode?.id ?? (dueReviews[0]?.nodeId ?? 'self-intro'),
    title: '自然说说',
    description: `用英语说几句，不着急`,
    prompt: outputPromptFor(targetNode?.id ?? (dueReviews[0]?.nodeId ?? 'self-intro')),
    expectedMinutes: 4,
  })

  const id = input.commitmentId ?? `commit_${period.userId.slice(0, 8)}_${toDateStr(now)}`

  return {
    id,
    userId: period.userId,
    goalPeriodId: period.id,
    date: toDateStr(now),
    quotaMinutes: period.dailyQuota.minutes,
    status: 'pending',
    adjustReason: 'none',
    tasks,
    createdAt: now.toISOString(),
  }
}
