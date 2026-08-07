import { diagnoseEnglishResponse } from '@/engine/diagnosis/english-error-classifier'
import type {
  CefrLevel,
  EnglishDiagnosisResult,
  EnglishErrorPattern,
  EnglishErrorType,
  EnglishSkillArea,
} from '@/core/models/learner'
import type { Message } from '@/core/models/session'

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2']

const CEFR_RANK: Record<CefrLevel, number> = {
  A1: 0,
  A2: 1,
  B1: 2,
  B2: 3,
  C1: 4,
  C2: 5,
}

const ENGLISH_SKILLS: EnglishSkillArea[] = [
  'vocabulary',
  'grammar',
  'fluency',
  'pronunciation',
  'comprehension',
  'expression',
]

const ENGLISH_ERROR_TYPES: EnglishErrorType[] = [
  'grammar-tense',
  'grammar-article',
  'grammar-preposition',
  'grammar-word-order',
  'grammar-agreement',
  'vocabulary-choice',
  'vocabulary-collocation',
  'expression-chinglish',
  'expression-incomplete',
  'fluency-hesitation',
]

export interface ExistingAssessmentProfile {
  cefr_level?: string | null
  known_vocabulary_size?: number | null
  strengths?: string[] | null
  weaknesses?: string[] | null
  sentences_produced?: number | null
  sessions_completed?: number | null
  error_patterns?: unknown
  profile_schema_version?: number | null
  preferences?: unknown
  learning_state?: unknown
}

export interface AssessmentDecision {
  nextAction: 'comprehensible_input'
  focus: EnglishSkillArea
  inputOutputRatio: {
    input: number
    output: number
  }
  preferredModality: 'speaking' | 'listening'
  difficulty: 'i+1'
  rationale: string
}

export interface AssessmentProfileResult {
  cefrLevel: CefrLevel
  levelConfidence: 'insufficient' | 'low' | 'medium'
  knownVocabularySize: number
  totalWordsObserved: number
  vocabularyMetric: 'observed_unique_words_v1'
  strengths: EnglishSkillArea[]
  weaknesses: EnglishSkillArea[]
  errorPatterns: EnglishErrorPattern[]
  newSentencesProduced: number
  sampleCount: number
  averageScores: {
    fluency: number
    accuracy: number
    complexity: number
  }
  nextDecision: AssessmentDecision
}

function isSkill(value: string): value is EnglishSkillArea {
  return ENGLISH_SKILLS.includes(value as EnglishSkillArea)
}

function isErrorType(value: unknown): value is EnglishErrorType {
  return typeof value === 'string' && ENGLISH_ERROR_TYPES.includes(value as EnglishErrorType)
}

function uniqueSkills(values: string[]): EnglishSkillArea[] {
  return Array.from(new Set(values.filter(isSkill)))
}

function average(values: number[]): number {
  if (values.length === 0) return 0
  return values.reduce((total, value) => total + value, 0) / values.length
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100
}

function errorToSkill(errorType: EnglishErrorType): EnglishSkillArea {
  if (errorType.startsWith('grammar-')) return 'grammar'
  if (errorType.startsWith('vocabulary-')) return 'vocabulary'
  if (errorType.startsWith('expression-')) return 'expression'
  return 'fluency'
}

function extractEnglishWords(responses: string[]): string[] {
  return responses.flatMap(response => (
    response.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) || []
  ))
}

function getAssessmentConfidence(sampleCount: number, totalWords: number): AssessmentProfileResult['levelConfidence'] {
  if (sampleCount < 3 || totalWords < 25) return 'insufficient'
  if (sampleCount >= 5 && totalWords >= 60) return 'medium'
  return 'low'
}

function countEnglishSentences(response: string): number {
  if (!/[a-z]{2,}/i.test(response)) return 0
  const sentences = response
    .split(/[.!?]+/)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.split(/\s+/).length >= 2)
  return Math.max(1, sentences.length)
}

function rankToCefr(rank: number): CefrLevel {
  const clamped = Math.max(0, Math.min(CEFR_LEVELS.length - 1, rank))
  return CEFR_LEVELS[clamped]
}

function estimateAssessmentLevel(
  diagnoses: EnglishDiagnosisResult[],
  sampleCount: number,
  totalWords: number,
  averageAccuracy: number,
  averageComplexity: number,
): CefrLevel {
  if (diagnoses.length === 0) return 'A1'

  const ranks = diagnoses
    .map(diagnosis => CEFR_RANK[diagnosis.cefrEstimate])
    .sort((left, right) => left - right)
  const medianRank = ranks[Math.floor((ranks.length - 1) / 2)]

  // A short placement can support only a provisional level. Higher levels
  // require both enough language and repeated structural evidence; one
  // memorised connector must never promote the whole profile.
  let evidenceCap = 0
  if (sampleCount >= 3 && totalWords >= 25) evidenceCap = 1
  if (sampleCount >= 4 && totalWords >= 55 && averageComplexity >= 0.2) evidenceCap = 2
  if (sampleCount >= 5 && totalWords >= 90 && averageComplexity >= 0.35) evidenceCap = 3
  if (sampleCount >= 5 && totalWords >= 130 && averageComplexity >= 0.5) evidenceCap = 4

  let supportedRank = Math.min(medianRank, evidenceCap)
  if (averageAccuracy < 0.55 && supportedRank > 0) supportedRank -= 1
  return rankToCefr(supportedRank)
}

function normaliseExistingPatterns(raw: unknown): EnglishErrorPattern[] {
  if (!Array.isArray(raw)) return []

  return raw.filter((pattern): pattern is EnglishErrorPattern => {
    if (!pattern || typeof pattern !== 'object') return false
    const candidate = pattern as Partial<EnglishErrorPattern>
    return isErrorType(candidate.type)
      && typeof candidate.frequency === 'number'
      && Array.isArray(candidate.examples)
      && typeof candidate.description === 'string'
  })
}

function mergeErrorPatterns(
  existing: EnglishErrorPattern[],
  diagnoses: EnglishDiagnosisResult[],
): EnglishErrorPattern[] {
  const merged = new Map<EnglishErrorType, EnglishErrorPattern>()

  for (const pattern of existing) {
    merged.set(pattern.type, {
      ...pattern,
      examples: Array.from(new Set(pattern.examples)).slice(0, 3),
    })
  }

  for (const diagnosis of diagnoses) {
    for (const error of diagnosis.errorsInResponse) {
      const current = merged.get(error.errorType)
      const examples = Array.from(new Set([
        ...(current?.examples || []),
        error.originalText,
      ])).slice(-3)

      merged.set(error.errorType, {
        type: error.errorType,
        frequency: (current?.frequency || 0) + 1,
        examples,
        description: current?.description || `Detected during placement assessment: ${error.errorType}`,
      })
    }
  }

  return Array.from(merged.values())
    .sort((left, right) => right.frequency - left.frequency)
    .slice(0, 8)
}

function buildDecision(
  cefrLevel: CefrLevel,
  averageAccuracy: number,
  averageFluency: number,
  weaknesses: EnglishSkillArea[],
): AssessmentDecision {
  const focus = weaknesses[0] || (averageAccuracy < 0.8 ? 'grammar' : 'expression')
  const needsMoreInput = averageAccuracy < 0.8 || weaknesses.includes('grammar')

  return {
    nextAction: 'comprehensible_input',
    focus,
    inputOutputRatio: needsMoreInput
      ? { input: 0.7, output: 0.3 }
      : { input: 0.6, output: 0.4 },
    // The placement is text-based, so the first follow-up deliberately tests
    // speaking/expression. Listening is scheduled only after it has evidence.
    preferredModality: 'speaking',
    difficulty: 'i+1',
    rationale: `以 ${cefrLevel} 为起点，先提供略高于当前水平的可理解输入，再安排少量 ${focus} 引导输出；当前文字评估不足以推断听力能力。${averageFluency < 0.2 ? '同时优先增加低压力口语表达机会。' : ''}`,
  }
}

export function buildAssessmentProfile(
  responseTexts: string[],
  existingProfile?: ExistingAssessmentProfile | null,
): AssessmentProfileResult {
  const responses = responseTexts.map(response => response.trim()).filter(Boolean)
  const history: Message[] = []
  const diagnoses: EnglishDiagnosisResult[] = []

  for (const [index, response] of responses.entries()) {
    diagnoses.push(diagnoseEnglishResponse(response, history))
    history.push({
      id: `placement-${index}`,
      sessionId: 'placement-assessment',
      role: 'user',
      messageType: 'answer',
      content: response,
      createdAt: new Date(index).toISOString(),
    })
  }

  const averageAccuracy = average(diagnoses.map(diagnosis => diagnosis.accuracyScore))
  const averageFluency = average(diagnoses.map(diagnosis => diagnosis.fluencyScore))
  const averageComplexity = average(diagnoses.map(diagnosis => diagnosis.complexityScore))
  const observedWords = extractEnglishWords(responses)
  const totalWordsObserved = observedWords.length
  const cefrLevel = estimateAssessmentLevel(
    diagnoses,
    responses.length,
    totalWordsObserved,
    averageAccuracy,
    averageComplexity,
  )

  const errorSkills = diagnoses.flatMap(diagnosis =>
    diagnosis.errorsInResponse.map(error => errorToSkill(error.errorType)),
  )
  const weaknesses = uniqueSkills([
    ...errorSkills,
    ...(averageComplexity < 0.2 ? ['expression'] : []),
    ...(averageFluency < 0.15 ? ['fluency'] : []),
    ...(existingProfile?.weaknesses || []),
  ]).slice(0, 4)

  const strengths = uniqueSkills([
    ...(averageAccuracy >= 0.75 && !weaknesses.includes('grammar') ? ['grammar'] : []),
    ...(averageFluency >= 0.2 && !weaknesses.includes('fluency') ? ['fluency'] : []),
    ...(averageComplexity >= 0.25 && !weaknesses.includes('expression') ? ['expression'] : []),
    ...(errorSkills.length === 0 ? ['vocabulary'] : []),
    ...(existingProfile?.strengths || []),
  ]).slice(0, 4)

  const errorPatterns = mergeErrorPatterns(
    normaliseExistingPatterns(existingProfile?.error_patterns),
    diagnoses,
  )
  // This is evidence observed in the placement, not a fabricated estimate of
  // the learner's total vocabulary. The explicit metric marker lets the UI
  // hide legacy multiplied/default values safely.
  const knownVocabularySize = new Set(observedWords).size
  const newSentencesProduced = responses.reduce(
    (total, response) => total + countEnglishSentences(response),
    0,
  )

  return {
    cefrLevel,
    levelConfidence: getAssessmentConfidence(responses.length, totalWordsObserved),
    knownVocabularySize,
    totalWordsObserved,
    vocabularyMetric: 'observed_unique_words_v1',
    strengths,
    weaknesses,
    errorPatterns,
    newSentencesProduced,
    sampleCount: responses.length,
    averageScores: {
      fluency: roundScore(averageFluency),
      accuracy: roundScore(averageAccuracy),
      complexity: roundScore(averageComplexity),
    },
    nextDecision: buildDecision(cefrLevel, averageAccuracy, averageFluency, weaknesses),
  }
}
