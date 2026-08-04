// ============================================================
// Engine Layer: Goal Planner
// 目标建立 — 由配额正推目标，绝不倒推
//
// 1. 档位 = 分桶判定（情绪一票否决 > CEFR带 × 完成率矩阵）
// 2. 周期可用总分钟 = 天数 × 档位分钟 × 0.8（承诺率，保证可完成）
// 3. 目标节点数 = 总分钟 ÷ 单节点预估分钟，封顶 3 个
// 4. 预计天数到下一节点 = 仅展示用，禁止反推压缩每日目标
// ============================================================

import type { CefrLevel } from '../../core/models/learner'
import type { GoalPeriod, GoalTier, KnowledgeGoal, KnowledgeSnapshot } from '../../core/models/goal'
import type { KnowledgeGraph, KnowledgeNode } from '../../core/knowledge-graph/graph-types'
import { getZPDCandidates } from '../../core/knowledge-graph/graph-queries'
import {
  decideQuotaTier,
  dailyUnitsForTier,
  dailyMinutesForTier,
  expectedDaysToNextNode,
} from './tier-quota'
import { addDays, toDateStr } from './date-utils'

export const PLANNER_CONFIG = {
  commitmentRate: 0.8,          // 承诺率：只承诺可完成量的 80%
  minNodeMinutes: 45,
  minutesPerDifficulty: 15,     // 每点难度 +15 分钟（self-intro 难度1 → 60 分钟 ≈ 2-3 会话）
  maxGoalNodes: 3,              // 周期内知识目标上限（防贪心）
  reviewMinutesPerSession: 10,  // 每次复习约 10 分钟
  sentencesPerDayByCefr: {
    A1: 4, A2: 6, B1: 8, B2: 10, C1: 12, C2: 12,
  } as Record<CefrLevel, number>,
  outputCommitmentRate: 0.7,    // 产出目标再打折
  defaultTargetMastery: 0.8,
} as const

/** 单节点预估学习分钟 = 45 + 难度 × 15（self-intro 难度 1 → 60 分钟） */
export function estimatedNodeMinutes(node: KnowledgeNode): number {
  return PLANNER_CONFIG.minNodeMinutes + node.difficulty * PLANNER_CONFIG.minutesPerDifficulty
}

export interface PlanGoalInput {
  userId: string
  snapshot: KnowledgeSnapshot
  completedNodeIds: string[]
  graph: KnowledgeGraph
  horizonDays?: number      // 默认 14
  tierOverride?: GoalTier   // 降档后的档位（service 层判定后传入），缺省用矩阵判定
  now?: Date
}

/**
 * 建立目标周期。
 * 节点选择：ZPD 候选（前置已完成）按难度升序取前 N 个。
 */
export function planGoalPeriod(input: PlanGoalInput): GoalPeriod {
  const { snapshot, completedNodeIds, graph } = input
  const horizonDays = input.horizonDays ?? 14

  // 1. 档位（知识量 → 分桶判定；可被降档覆盖）
  const tier: GoalTier = input.tierOverride ?? decideQuotaTier({
    cefrLevel: snapshot.cefrLevel,
    recentCompletionRate: snapshot.recentCompletionRate,
    emotionalState: snapshot.emotionalState,
  })
  const units = dailyUnitsForTier(tier)
  const minutes = dailyMinutesForTier(tier)

  // 2. 周期可用总分钟（承诺率打折）
  const totalAvailable = horizonDays * minutes * PLANNER_CONFIG.commitmentRate

  // 3. 目标节点数（用候选节点实际难度估算）
  const candidates = getZPDCandidates(completedNodeIds, graph)
  if (candidates.length === 0) {
    // 全部完成 — 周期只做复习与产出，不设新知识目标
    return buildPeriod({ ...input, horizonDays, tier, units, minutes, totalAvailable, knowledgeGoals: [] })
  }
  const avgNodeMinutes = Math.round(
    candidates.slice(0, PLANNER_CONFIG.maxGoalNodes).reduce((sum, n) => sum + estimatedNodeMinutes(n), 0) /
    Math.min(candidates.length, PLANNER_CONFIG.maxGoalNodes)
  )
  const targetNodeCount = Math.max(
    1,
    Math.min(PLANNER_CONFIG.maxGoalNodes, Math.floor(totalAvailable / avgNodeMinutes))
  )

  // 4. 目标节点（难度升序，符合 ZPD）
  const targetNodes = candidates.slice(0, targetNodeCount)
  const knowledgeGoals: KnowledgeGoal[] = targetNodes.map(node => ({
    nodeId: node.id,
    targetMastery: PLANNER_CONFIG.defaultTargetMastery,
  }))

  return buildPeriod({ ...input, horizonDays, tier, units, minutes, totalAvailable, knowledgeGoals })
}

function buildPeriod(input: PlanGoalInput & {
  horizonDays: number
  tier: GoalTier
  units: number
  minutes: number
  totalAvailable: number
  knowledgeGoals: KnowledgeGoal[]
}): GoalPeriod {
  const { userId, snapshot, horizonDays, tier, units, minutes, knowledgeGoals } = input
  const now = input.now ?? new Date()
  const startDate = toDateStr(now)
  const endDate = toDateStr(addDays(now, horizonDays - 1))

  // 产出目标：每日产出句数 × 天数 × 承诺率
  const sentencesPerDay = PLANNER_CONFIG.sentencesPerDayByCefr[snapshot.cefrLevel] ?? 4
  const targetSentences = Math.max(
    20,
    Math.round(sentencesPerDay * horizonDays * PLANNER_CONFIG.outputCommitmentRate)
  )

  // 复习目标：周期内复习次数（由复习配额 ÷ 单次复习分钟）
  const reviewMinutes = Math.round(minutes * 0.4)
  const targetReviews = Math.max(
    knowledgeGoals.length,
    Math.ceil((horizonDays * reviewMinutes) / PLANNER_CONFIG.reviewMinutesPerSession)
  )

  return {
    id: `goal_${userId.slice(0, 8)}_${startDate}`,
    userId,
    horizonDays,
    startDate,
    endDate,
    status: 'active',
    knowledgeGoals,
    outputGoals: { targetSentences },
    reviewGoals: { targetReviews },
    dailyQuota: {
      tier,
      units,
      minutes,
      newMinutes: Math.round(minutes * 0.6),
      reviewMinutes,
    },
    estimatedDaysToNextNode: expectedDaysToNextNode(tier, snapshot.cefrLevel),
    createdAt: now.toISOString(),
  }
}
