import { evaluateReviewAnswer } from './answer-evaluator'

export interface ReplayTargetInput {
  originalText: string
  correctedText?: string | null
}

export interface ReplayTargetEvaluation {
  passed: boolean
  score: number
  referenceAnswer: string
  reason: 'empty' | 'exact_or_equivalent' | 'target_pattern' | 'insufficient_match'
}

const TOKEN_ALIASES: Record<string, string[]> = {
  dont: ['do', 'not'],
  doesnt: ['does', 'not'],
  didnt: ['did', 'not'],
  isnt: ['is', 'not'],
  arent: ['are', 'not'],
  wasnt: ['was', 'not'],
  werent: ['were', 'not'],
  cant: ['cannot'],
  wont: ['will', 'not'],
  im: ['i', 'am'],
  youre: ['you', 'are'],
  theyre: ['they', 'are'],
}

function normalizeTokens(value: string): string[] {
  const raw = (value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0027\u2019]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)

  return raw.flatMap(token => TOKEN_ALIASES[token] || [token])
}

function longestCommonSubsequenceLength(left: string[], right: string[]): number {
  const matrix = Array.from({ length: left.length + 1 }, () => Array<number>(right.length + 1).fill(0))
  for (let row = 1; row <= left.length; row += 1) {
    for (let column = 1; column <= right.length; column += 1) {
      matrix[row][column] = left[row - 1] === right[column - 1]
        ? matrix[row - 1][column - 1] + 1
        : Math.max(matrix[row - 1][column], matrix[row][column - 1])
    }
  }
  return matrix[left.length][right.length]
}

function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false
  for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    if (needle.every((token, offset) => haystack[start + offset] === token)) return true
  }
  return false
}

function getChangedReferenceIndexes(original: string[], corrected: string[]): number[] {
  const remaining = new Map<string, number>()
  for (const token of original) remaining.set(token, (remaining.get(token) || 0) + 1)

  const changed: number[] = []
  corrected.forEach((token, index) => {
    const count = remaining.get(token) || 0
    if (count > 0) remaining.set(token, count - 1)
    else changed.push(index)
  })

  if (changed.length === 0 && original.join(' ') !== corrected.join(' ')) {
    return corrected.map((_, index) => index)
  }
  return changed
}

function hasChangedPattern(attempt: string[], reference: string[], changedIndexes: number[]): boolean {
  if (changedIndexes.length === 0) return false

  const changedTokensPresent = changedIndexes.every(index => attempt.includes(reference[index]))
  if (!changedTokensPresent) return false

  return changedIndexes.every(index => {
    if (index > 0 && index + 1 < reference.length) {
      const triple = reference.slice(index - 1, index + 2)
      if (containsSequence(attempt, triple)) return true
    }

    const pairs: string[][] = []
    if (index > 0) pairs.push(reference.slice(index - 1, index + 1))
    if (index + 1 < reference.length) pairs.push(reference.slice(index, index + 2))
    return pairs.length === 0
      ? attempt.includes(reference[index])
      : pairs.some(pattern => containsSequence(attempt, pattern))
  })
}

export function evaluateReplayTarget(
  attempt: string,
  target: ReplayTargetInput,
): ReplayTargetEvaluation {
  const referenceAnswer = (target.correctedText || target.originalText || '').trim()
  const attemptTokens = normalizeTokens(attempt)
  const referenceTokens = normalizeTokens(referenceAnswer)
  const originalTokens = normalizeTokens(target.originalText)

  if (attemptTokens.length === 0 || referenceTokens.length === 0) {
    return { passed: false, score: 0, referenceAnswer, reason: 'empty' }
  }

  const base = evaluateReviewAnswer(attempt, [referenceAnswer])
  const exactOrEmbedded = containsSequence(attemptTokens, referenceTokens)
  if (base.passed || exactOrEmbedded) {
    const changedIndexes = getChangedReferenceIndexes(originalTokens, referenceTokens)
    const changeGuardPassed = changedIndexes.length === 0
      || hasChangedPattern(attemptTokens, referenceTokens, changedIndexes)
    if (changeGuardPassed) {
      return {
        passed: true,
        score: Math.max(base.score, exactOrEmbedded ? 1 : 0),
        referenceAnswer,
        reason: 'exact_or_equivalent',
      }
    }
  }

  const changedIndexes = getChangedReferenceIndexes(originalTokens, referenceTokens)
  const patternMatched = hasChangedPattern(attemptTokens, referenceTokens, changedIndexes)
  const referenceCoverage = longestCommonSubsequenceLength(referenceTokens, attemptTokens) / referenceTokens.length

  if (patternMatched || (changedIndexes.length === 0 && referenceTokens.length === 1 && attemptTokens.includes(referenceTokens[0]))) {
    return {
      passed: true,
      score: Math.max(base.score, referenceCoverage),
      referenceAnswer,
      reason: 'target_pattern',
    }
  }

  return {
    passed: false,
    score: Math.max(base.score, referenceCoverage),
    referenceAnswer,
    reason: 'insufficient_match',
  }
}
