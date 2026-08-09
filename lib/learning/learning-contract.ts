export const LEARNING_CONTRACT_OPENING = '今天想把英语用在什么地方？可以直接用中文或英文告诉我。'

export const LEARNING_GOALS = ['confidence', 'everyday', 'ielts', 'study_abroad', 'work'] as const
export const LEARNING_SUPPORT_LEVELS = ['chinese', 'balanced', 'english'] as const
export const LEARNING_PACES = ['gentle', 'natural', 'challenge'] as const

export type LearningGoal = (typeof LEARNING_GOALS)[number]
export type LearningSupport = (typeof LEARNING_SUPPORT_LEVELS)[number]
export type LearningPace = (typeof LEARNING_PACES)[number]

export interface LearningContract {
  goal: LearningGoal
  support: LearningSupport
  pace: LearningPace
  source: 'inferred' | 'user'
  confidence: number
}

export const LEARNING_GOAL_LABELS: Record<LearningGoal, string> = {
  confidence: '敢于开口',
  everyday: '日常交流',
  ielts: '雅思备考',
  study_abroad: '出国场景',
  work: '工作英语',
}

export const LEARNING_SUPPORT_LABELS: Record<LearningSupport, string> = {
  chinese: '中文辅助',
  balanced: '双语平衡',
  english: '英语沉浸',
}

export const LEARNING_PACE_LABELS: Record<LearningPace, string> = {
  gentle: '轻柔起步',
  natural: '自然推进',
  challenge: '适度挑战',
}

const GOAL_PATTERNS: Array<{ goal: LearningGoal; pattern: RegExp }> = [
  { goal: 'ielts', pattern: /雅思|ielts|托福|toefl|口语考试|写作考试|备考/i },
  { goal: 'study_abroad', pattern: /出国|留学|旅行|旅游|机场|海关|酒店|租房|海外|签证|study abroad|travel|airport/i },
  { goal: 'work', pattern: /工作|职场|面试|会议|汇报|邮件|客户|商务|求职|work|job|interview|meeting|business/i },
  { goal: 'confidence', pattern: /零基础|没基础|不会|不敢|开不了口|怕说错|入门|beginner|confidence|speak up/i },
]

function includesAny(value: unknown, allowed: readonly string[]): value is string {
  return typeof value === 'string' && allowed.includes(value)
}

function clampConfidence(value: unknown, fallback = 0.72): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(1, Math.max(0, value))
}

function textSignals(text: string) {
  const chineseChars = (text.match(/[\u3400-\u9fff]/g) || []).length
  const englishWords = text.match(/[a-z]+(?:'[a-z]+)?/gi) || []
  const meaningfulLength = chineseChars + englishWords.join('').length
  return {
    chineseChars,
    englishWordCount: englishWords.length,
    chineseRatio: meaningfulLength > 0 ? chineseChars / meaningfulLength : 0,
  }
}

export function inferLearningContract(input: string): LearningContract {
  const text = input.trim()
  const signals = textSignals(text)
  const matchedGoal = GOAL_PATTERNS.find(item => item.pattern.test(text))?.goal || 'everyday'

  const asksForEnglishOnly = /全英|只说英文|纯英|english only|no chinese/i.test(text)
  const asksForChineseHelp = /中文|双语|看不懂|解释|翻译|chinese|translate/i.test(text)
  const support: LearningSupport = asksForEnglishOnly
    ? 'english'
    : asksForChineseHelp || signals.chineseRatio >= 0.45
      ? 'chinese'
      : signals.englishWordCount >= 10
        ? 'english'
        : 'balanced'

  const asksForChallenge = /挑战|严格|高强度|冲刺|难一点|challenge|intensive/i.test(text)
  const needsGentleStart = matchedGoal === 'confidence' || /慢一点|简单|轻松|温柔|gentle|slow/i.test(text)
  const pace: LearningPace = needsGentleStart
    ? 'gentle'
    : asksForChallenge || ((matchedGoal === 'ielts' || matchedGoal === 'work') && support === 'english')
      ? 'challenge'
      : 'natural'

  const evidenceCount = GOAL_PATTERNS.filter(item => item.pattern.test(text)).length
    + Number(asksForEnglishOnly || asksForChineseHelp)
    + Number(asksForChallenge || needsGentleStart)

  return {
    goal: matchedGoal,
    support,
    pace,
    source: 'inferred',
    confidence: Math.min(0.94, 0.62 + evidenceCount * 0.08),
  }
}

export function normalizeLearningContract(value: unknown): LearningContract | null {
  if (!value || typeof value !== 'object') return null
  const contract = value as Partial<LearningContract>
  if (!includesAny(contract.goal, LEARNING_GOALS)) return null
  if (!includesAny(contract.support, LEARNING_SUPPORT_LEVELS)) return null
  if (!includesAny(contract.pace, LEARNING_PACES)) return null

  return {
    goal: contract.goal as LearningGoal,
    support: contract.support as LearningSupport,
    pace: contract.pace as LearningPace,
    source: contract.source === 'user' ? 'user' : 'inferred',
    confidence: clampConfidence(contract.confidence),
  }
}

export function learningContractSummary(contract: LearningContract): string {
  return `${LEARNING_GOAL_LABELS[contract.goal]} · ${LEARNING_SUPPORT_LABELS[contract.support]} · ${LEARNING_PACE_LABELS[contract.pace]}`
}

export function keepOnlyLastQuestion(response: string): string {
  const segments = response
    .match(/[^.!?。！？]+(?:[.!?。！？]+|$)/g)
    ?.map(segment => segment.trim())
    .filter(Boolean)

  if (!segments) return response.trim()
  let keptQuestion = false
  const result = [...segments].reverse().filter(segment => {
    if (!/[?？]/.test(segment)) return true
    if (keptQuestion) return false
    keptQuestion = true
    return true
  }).reverse()

  return result.join(' ').trim()
}

export function buildLearningContractPrompt(
  contract: LearningContract,
  options: { bootstrap?: boolean; confidenceWindow?: boolean } = {},
): string {
  const languageInstruction: Record<LearningSupport, string> = {
    chinese: 'Use short, easy English and add brief Chinese meaning support only when it helps comprehension.',
    balanced: 'Lead with natural English; use concise Chinese support only when comprehension would otherwise break.',
    english: 'Keep all user-facing conversation in English and make the wording understandable from context.',
  }
  const paceInstruction: Record<LearningPace, string> = {
    gentle: 'Keep the cognitive load very low: one idea and one easy question at a time.',
    natural: 'Keep a natural conversational rhythm with one focused follow-up question.',
    challenge: 'Add a modest i+1 challenge while keeping the task achievable and conversational.',
  }

  return `## CURRENT LEARNING CONTRACT (USER-VISIBLE AND EDITABLE)
Goal: ${LEARNING_GOAL_LABELS[contract.goal]} (${contract.goal})
Language support: ${LEARNING_SUPPORT_LABELS[contract.support]} (${contract.support})
Pace: ${LEARNING_PACE_LABELS[contract.pace]} (${contract.pace})

Contract rules:
- ${languageInstruction[contract.support]}
- ${paceInstruction[contract.pace]}
- Adapt the topic to the stated goal without announcing a test or a level.
${options.bootstrap ? '- The latest user message states their intent. Acknowledge it briefly, then begin with ONE small, relevant English prompt. Do not assess or correct that intent message.' : ''}
${options.confidenceWindow ? '- This is within the first three practice turns. Respond to meaning first. If a better form is useful, weave it into a natural recast. Never label an error, explain a rule, show a correction card, or ask the learner to repeat after you.' : ''}`
}
