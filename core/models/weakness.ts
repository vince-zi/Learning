// ============================================================
// Core model: English learning evidence and weakness state
//
// This module is deliberately provider- and database-agnostic. The LLM may
// suggest text, but these enums and evidence fields are owned by the app.
// ============================================================

export const ERROR_TYPES = [
  'vocabulary',
  'grammar',
  'word_order',
  'meaning',
  'listening',
  'pronunciation',
  'spelling',
  'unknown',
] as const

export type ErrorType = (typeof ERROR_TYPES)[number]

export const MASTERY_STATUSES = [
  'new',
  'learning',
  'weak',
  'provisional',
  'mastered',
] as const

export type MasteryStatus = (typeof MASTERY_STATUSES)[number]
export type HintLevel = 0 | 1 | 2 | 3
export type EvidenceCompleteness = 'legacy' | 'partial' | 'complete'
export type RecommendationDecision = 'accept' | 'adjust' | 'skip'

export interface WeaknessAttempt {
  id?: string
  sessionId?: string | null
  practiceId?: string | null
  knowledgeNodeId?: string | null
  errorType: ErrorType
  legacyErrorType?: string | null
  errorPattern?: string | null
  userAnswer: string
  targetAnswer?: string | null
  correct: boolean
  hintLevel: HintLevel | null
  sawFullAnswer: boolean
  assistedSuccess: boolean
  independentSuccess: boolean
  transferPassed: boolean
  occurredAt: string
}

export interface WeaknessState {
  weaknessKey: string
  knowledgeNodeId: string | null
  errorType: ErrorType
  legacyErrorType: string | null
  errorPattern: string | null
  status: MasteryStatus
  masteryLevel: 0 | 1 | 2 | 3
  errorCount: number
  attemptCount: number
  assistedCorrectCount: number
  independentCorrectCount: number
  transferPassCount: number
  consecutiveErrors: number
  consecutiveIndependentCorrect: number
  averageHintLevel: number
  lastErrorAt: string | null
  lastPracticedAt: string | null
  nextReviewAt: string | null
  evidenceCompleteness: EvidenceCompleteness
  recentAttempts: WeaknessAttempt[]
}

export interface StableLearningPreferences {
  primaryGoal: 'speaking' | 'listening' | 'reading' | 'general'
  dailyMinutes: number
  preferredTopics: string[]
  prefersChineseExplanation: boolean
  voicePracticeEnabled: boolean
  difficultyPreference?: 'gentle' | 'balanced' | 'challenging'
}

export interface DynamicLearningState {
  overallLevel: string
  activeSkillIds: string[]
  weakSkillIds: string[]
  masteredSkillIds: string[]
  recentAccuracy: number
  independentAccuracy: number
  averageHintLevel: number
  nextReviewAt: string | null
  lastSessionAt: string | null
  learningPace: 'slow' | 'steady' | 'fast'
  recentStallCount: number
}

export interface StructuredUserLearningProfile {
  schemaVersion: 2
  userId: string
  preferences: StableLearningPreferences
  currentState: DynamicLearningState
  updatedAt: string
}

export interface LocalDataEnvelope<T> {
  schemaVersion: 2
  userId: string | null
  updatedAt: string
  data: T
}

export function isErrorType(value: unknown): value is ErrorType {
  return typeof value === 'string' && ERROR_TYPES.includes(value as ErrorType)
}

/**
 * Map the existing granular classifier values to the stable rule vocabulary.
 * The original value is retained separately as legacyErrorType.
 */
export function normalizeErrorType(value: unknown): ErrorType {
  if (isErrorType(value)) return value
  if (typeof value !== 'string') return 'unknown'

  if (value.startsWith('grammar-')) {
    return value === 'grammar-word-order' ? 'word_order' : 'grammar'
  }
  if (value.startsWith('vocabulary-')) return 'vocabulary'
  if (value === 'expression-chinglish' || value === 'expression-incomplete') return 'meaning'
  if (value === 'fluency-hesitation') return 'unknown'
  return 'unknown'
}

export function isRecommendationDecision(value: unknown): value is RecommendationDecision {
  return value === 'accept' || value === 'adjust' || value === 'skip'
}

