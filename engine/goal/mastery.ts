// ============================================================
// Engine Layer: Mastery
// 节点掌握度 — 0→1 连续量，非二元
//
// 每次会话：masteryDelta = 结构分 × 0.3 + 质量分 × 0.7
// 节点完成条件：mastery ≥ 0.8（完成后进入间隔重复队列，非退出）
// ============================================================

export const MASTERY_CONFIG = {
  structuralWeight: 0.3,
  qualityWeight: 0.7,
  completionThreshold: 0.8,
  maxMastery: 1,
} as const

/** 会话质量 → 掌握度增量 */
export function computeMasteryDelta(structuralScore: number, qualityScore: number): number {
  return Math.round(
    (structuralScore * MASTERY_CONFIG.structuralWeight +
      qualityScore * MASTERY_CONFIG.qualityWeight) * 100
  ) / 100
}

/** 应用增量（clamp 0-1） */
export function applyMastery(current: number, delta: number): number {
  return Math.round(Math.min(MASTERY_CONFIG.maxMastery, Math.max(0, current + delta)) * 100) / 100
}

/** 节点是否完成 */
export function isNodeCompleted(mastery: number, target: number = MASTERY_CONFIG.completionThreshold): boolean {
  return mastery >= target
}

/** 掌握度 → 用户可见的档位文案 */
export function masteryLevelLabel(mastery: number): string {
  if (mastery >= MASTERY_CONFIG.completionThreshold) return '已掌握'
  if (mastery >= 0.6) return '接近掌握'
  if (mastery >= 0.35) return '练习中'
  if (mastery > 0) return '刚起步'
  return '未开始'
}
