const PLACEHOLDER_CORRECTION = /^(?:\.{2,}|…+|待\s*AI\s*修正(?:\.{2,}|…+)?|待修正|pending|n\/?a|null|undefined)$/i

export function normalizeComparableTokens(value: string): string[] {
  return (value || '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

export function hasSubstantiveLanguageDifference(original: string, corrected: string): boolean {
  const originalTokens = normalizeComparableTokens(original)
  const correctedTokens = normalizeComparableTokens(corrected)
  if (originalTokens.length === 0 || correctedTokens.length === 0) return false
  if (originalTokens.length !== correctedTokens.length) return true
  return originalTokens.some((token, index) => token !== correctedTokens[index])
}

export function isUsableCorrection(original: string, corrected: unknown): corrected is string {
  if (typeof corrected !== 'string') return false
  const source = (original || '').trim()
  const candidate = corrected.trim()
  if (!source || !candidate || PLACEHOLDER_CORRECTION.test(candidate)) return false
  if (!/[a-z]/i.test(source) || !/[a-z]/i.test(candidate)) return false
  return hasSubstantiveLanguageDifference(source, candidate)
}

export function selectUsableCorrection(original: string, ...candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    if (isUsableCorrection(original, candidate)) return candidate.trim()
  }
  return null
}

export function isEligibleLearningEvidence(original: string, corrected: unknown): corrected is string {
  const sourceTokens = normalizeComparableTokens(original)
  if (sourceTokens.length === 0 || !isUsableCorrection(original, corrected)) return false

  const correctedTokens = normalizeComparableTokens(corrected)
  const looksLikeRuleAnnotation = /\b(?:past|present|future)\s+tense\b|\b(?:grammar|preposition|article|correct\s+form)\b/i.test(corrected)
  if (looksLikeRuleAnnotation || correctedTokens.length < 3) return false

  // A reference answer must be sentence-like, not a one-token replacement.
  // Keep legitimate legacy entries such as "cat" -> "I could choose a cat",
  // while rejecting "I go yesterday" -> "went (past tense)".
  if (sourceTokens.length >= 3 && correctedTokens.length < Math.ceil(sourceTokens.length * 0.6)) {
    return false
  }

  return true
}
