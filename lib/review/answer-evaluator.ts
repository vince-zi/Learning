export interface ReviewAnswerEvaluation {
  passed: boolean
  score: number
  bestAnswer: string
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'of', 'for', 'on', 'in', 'at', 'by', 'with', 'and',
  'or', 'but', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being',
])

const PHRASE_ALIASES: Array<[RegExp, string]> = [
  [/\bswitch\s+on\b/g, 'turnon'],
  [/\bturn\s+on\b/g, 'turnon'],
  [/\bswitch\s+off\b/g, 'turnoff'],
  [/\bturn\s+off\b/g, 'turnoff'],
  [/\bmobile\s+phone\b/g, 'phone'],
  [/\bcell\s+phone\b/g, 'phone'],
  [/\bcoffee\s+shop\b/g, 'cafe'],
]

const WORD_ALIASES: Record<string, string> = {
  dont: 'do not',
  doesnt: 'does not',
  didnt: 'did not',
  isnt: 'is not',
  arent: 'are not',
  wasnt: 'was not',
  werent: 'were not',
  hasnt: 'has not',
  havent: 'have not',
  hadnt: 'had not',
  cant: 'cannot',
  wont: 'will not',
  wouldnt: 'would not',
  shouldnt: 'should not',
  couldnt: 'could not',
  im: 'i am',
  youre: 'you are',
  theyre: 'they are',
  love: 'like',
  enjoy: 'like',
  study: 'learn',
  studying: 'learn',
  learning: 'learn',
  film: 'movie',
  wonderful: 'great',
  excellent: 'great',
  good: 'great',
  issue: 'problem',
  question: 'problem',
}

function stemWord(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3)
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2)
  if (word.length > 4 && word.endsWith('s')) return word.slice(0, -1)
  return word
}

function editDistance(a: string, b: string): number {
  const matrix = Array.from({ length: b.length + 1 }, (_, row) =>
    Array.from({ length: a.length + 1 }, (_, column) => row === 0 ? column : column === 0 ? row : 0)
  )

  for (let row = 1; row <= b.length; row += 1) {
    for (let column = 1; column <= a.length; column += 1) {
      matrix[row][column] = a[column - 1] === b[row - 1]
        ? matrix[row - 1][column - 1]
        : Math.min(
            matrix[row - 1][column - 1] + 1,
            matrix[row][column - 1] + 1,
            matrix[row - 1][column] + 1,
          )
    }
  }

  return matrix[b.length][a.length]
}

function normalizeTokens(input: string): string[] {
  let normalized = (input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')

  for (const [pattern, replacement] of PHRASE_ALIASES) {
    normalized = normalized.replace(pattern, replacement)
  }

  normalized = normalized.replace(/[\u0027\u2019]/g, '')
  normalized = normalized.replace(/[^a-z0-9\s]/g, ' ')
  const rawTokens = normalized.split(/\s+/).filter(Boolean)
  const expanded: string[] = []

  for (const token of rawTokens) {
    const alias = WORD_ALIASES[token]
    if (alias) expanded.push(...alias.split(' '))
    else expanded.push(stemWord(token))
  }

  return expanded
}

function isSpellingAccurate(attemptTokens: string[], referenceTokens: string[]): boolean {
  for (const attempt of attemptTokens) {
    if (attempt.length <= 2 || referenceTokens.includes(attempt)) continue
    const looksLikeTypo = referenceTokens.some(reference =>
      reference.length > 2
      && editDistance(attempt, reference) > 0
      && editDistance(attempt, reference) <= 2
      && Math.abs(attempt.length - reference.length) <= 1
    )
    if (looksLikeTypo) return false
  }
  return true
}

function longestCommonSubsequenceLength(a: string[], b: string[]): number {
  const matrix = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0))
  for (let row = 1; row <= a.length; row += 1) {
    for (let column = 1; column <= b.length; column += 1) {
      matrix[row][column] = a[row - 1] === b[column - 1]
        ? matrix[row - 1][column - 1] + 1
        : Math.max(matrix[row - 1][column], matrix[row][column - 1])
    }
  }
  return matrix[a.length][b.length]
}

export function evaluateReviewAnswer(
  attempt: string,
  referenceAnswers: string[],
): ReviewAnswerEvaluation {
  const attemptTokens = normalizeTokens(attempt)
  if (attemptTokens.length === 0 || referenceAnswers.length === 0) {
    return { passed: false, score: 0, bestAnswer: referenceAnswers[0] || '' }
  }

  let best: ReviewAnswerEvaluation = { passed: false, score: 0, bestAnswer: referenceAnswers[0] || '' }

  for (const referenceAnswer of referenceAnswers) {
    const referenceTokens = normalizeTokens(referenceAnswer)
    const attemptSet = new Set(attemptTokens)
    const referenceSet = new Set(referenceTokens)
    const intersection = [...attemptSet].filter(token => referenceSet.has(token)).length
    const union = new Set([...attemptSet, ...referenceSet]).size
    const jaccard = union === 0 ? 0 : intersection / union

    const attemptContent = attemptTokens.filter(token => !STOP_WORDS.has(token))
    const referenceContent = referenceTokens.filter(token => !STOP_WORDS.has(token))
    const attemptContentSet = new Set(attemptContent)
    const referenceContentSet = new Set(referenceContent)
    const contentIntersection = [...referenceContentSet].filter(token => attemptContentSet.has(token)).length
    const coverage = referenceContentSet.size === 0 ? 0 : contentIntersection / referenceContentSet.size
    const precision = attemptContentSet.size === 0 ? 0 : contentIntersection / attemptContentSet.size
    const order = referenceTokens.length === 0
      ? 0
      : longestCommonSubsequenceLength(attemptTokens, referenceTokens) / Math.max(attemptTokens.length, referenceTokens.length)
    const spellingAccurate = isSpellingAccurate(attemptTokens, referenceTokens)
    const exact = attemptTokens.join(' ') === referenceTokens.join(' ')
    const score = exact ? 1 : (jaccard * 0.45) + (coverage * 0.35) + (order * 0.2)
    const passed = spellingAccurate && (
      exact
      || (score >= 0.72 && coverage >= 0.85 && order >= 0.55)
      || (coverage >= 0.95 && precision >= 0.65 && order >= 0.5)
    )

    if (score > best.score || (passed && !best.passed)) {
      best = { passed, score, bestAnswer: referenceAnswer }
    }
  }

  return best
}
