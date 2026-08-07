// ============================================================
// Self-Assessment State Machine
// 用户对复习结果的自我评价 → 驱动差异化间隔复习
//
// 不认识 (forgot)  → mastery=0, next_review_at=now (当天再次出现)
// 有印象 (vague)   → mastery=1, next_review_at=now+1day (第二天)
// 已掌握 (mastered) → mastery=2, next_review_at=now+3days (三天后)
// 连续两次已掌握    → mastery=3, next_review_at=now+7days (七天后)
// ============================================================

export type SelfAssessment = 'forgot' | 'vague' | 'mastered';

export const SELF_ASSESSMENT_LABELS: Record<SelfAssessment, string> = {
  forgot: '不认识',
  vague: '有印象',
  mastered: '已掌握',
};

/** Map self-assessment → new mastery level (0-3). */
export function selfAssessmentToMastery(assessment: SelfAssessment, currentMastery: number): number {
  switch (assessment) {
    case 'forgot':
      // 不认识 → 重置为 0，当天再次出现
      return 0;
    case 'vague':
      // 有印象 → mastery=1，明天复习
      return 1;
    case 'mastered':
      // 已掌握 → mastery+1 (cap at 3)
      // 如果当前已经是 mastered (2+)，连续两次 → 3
      return Math.min(currentMastery + 1, 3);
  }
}

/**
 * Get the next review interval in days based on self-assessment.
 * Returns 0 for "不认识" (review today — always due).
 */
export function selfAssessmentIntervalDays(assessment: SelfAssessment, newMastery: number): number {
  switch (assessment) {
    case 'forgot':
      return 0; // 当天再次出现
    case 'vague':
      return 1; // 明天
    case 'mastered':
      if (newMastery >= 3) return 7;  // 连续两次已掌握 → 7 天
      return 3;                        // 已掌握 → 3 天
  }
}

/** Calculate next_review_at ISO string from assessment + mastery. */
export function computeNextReviewAt(assessment: SelfAssessment, newMastery: number): string {
  const days = selfAssessmentIntervalDays(assessment, newMastery);
  // For "不认识" (0 days), set to now so it's immediately due
  const ms = days === 0 ? 0 : days * 24 * 60 * 60 * 1000;
  return new Date(Date.now() + ms).toISOString();
}

/**
 * Build the full update payload for error_records after a self-assessment.
 */
export function buildSelfAssessmentUpdate(assessment: SelfAssessment, currentMastery: number) {
  const newMastery = selfAssessmentToMastery(assessment, currentMastery);
  const nextReviewAt = computeNextReviewAt(assessment, newMastery);
  const isFullyMastered = newMastery >= 3;

  return {
    self_assessment: assessment,
    mastery_level: newMastery,
    next_review_at: nextReviewAt,
    last_reviewed_at: new Date().toISOString(),
    noted_by_user: isFullyMastered,
    review_checkpoint: isFullyMastered ? 'mastered' as const : 'scheduled' as const,
  };
}
