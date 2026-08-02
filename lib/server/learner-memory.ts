// ============================================================
// Server helper: learner memory normalization and extraction
// ============================================================

export type LearnerMemoryEntry = {
  val: string
  t: number
  confidence?: number
  source?: 'deterministic' | 'llm'
}

export type LearnerMemoryKv = Record<string, LearnerMemoryEntry | string>

const MAX_VALUE_LENGTH = 120
const MAX_KEYS_PER_UPDATE = 6

const SENSITIVE_KEY_RE = /(password|passcode|secret|token|key|address|phone|email|card|bank|medical|health|illness|politic|religion)/i
const STABLE_KEY_RE = /^(name|job|location|from|pet|hobby|likes|learning_goal|studies|works_as)/
const TRANSIENT_KEY_RE = /^(today|current|temporary|mood|feeling)/

function cleanValue(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const cleaned = value
    .replace(/\s+/g, ' ')
    .replace(/^[`"'“”‘’\s]+|[`"'“”‘’\s]+$/g, '')
    .trim()
  if (cleaned.length < 2) return null
  return cleaned.slice(0, MAX_VALUE_LENGTH)
}

function isSafeKey(key: string): boolean {
  return /^[a-z][a-z0-9_]{1,40}$/.test(key) && !SENSITIVE_KEY_RE.test(key)
}

export function getActiveMemoryKv(memoryKv: LearnerMemoryKv, now = Date.now()): Record<string, string> {
  const active: Record<string, string> = {}

  for (const [key, rawEntry] of Object.entries(memoryKv || {})) {
    if (!isSafeKey(key)) continue

    const entry = rawEntry && typeof rawEntry === 'object' && 'val' in rawEntry
      ? rawEntry as LearnerMemoryEntry
      : { val: String(rawEntry), t: now }

    const value = cleanValue(entry.val)
    if (!value) continue

    const ageDays = (now - Number(entry.t || now)) / (1000 * 60 * 60 * 24)
    const ttlDays = STABLE_KEY_RE.test(key) ? 180 : TRANSIENT_KEY_RE.test(key) ? 7 : 60
    if (ageDays <= ttlDays) {
      active[key] = value
    }
  }

  return active
}

export function parseLlmMemoryJson(rawText: string | null | undefined): Record<string, string> {
  if (!rawText) return {}

  try {
    const parsed = JSON.parse(rawText)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}

    const result: Record<string, string> = {}
    for (const [rawKey, rawValue] of Object.entries(parsed).slice(0, MAX_KEYS_PER_UPDATE)) {
      const key = rawKey.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
      if (!isSafeKey(key)) continue

      const value = cleanValue(
        typeof rawValue === 'object' && rawValue !== null ? JSON.stringify(rawValue) : rawValue
      )
      if (value) result[key] = value
    }
    return result
  } catch {
    return {}
  }
}

export function extractDeterministicMemory(userMessage: string): Record<string, string> {
  const text = userMessage.trim()
  if (!text || text === '[INIT_FREE_CONVERSATION]' || text === 'I am ready to review.') return {}
  if (!/[a-zA-Z]{3,}/.test(text)) return {}

  const facts: Record<string, string> = {}
  const normalized = text.replace(/\s+/g, ' ').trim()

  const patterns: Array<[RegExp, string, (match: RegExpMatchArray) => string]> = [
    [/\bmy name is ([a-z][a-z\s'-]{1,40})\b/i, 'name', m => m[1]],
    [/\bi am from ([a-z][a-z\s,'-]{1,60})\b/i, 'from', m => m[1]],
    [/\bi live in ([a-z][a-z\s,'-]{1,60})\b/i, 'location', m => m[1]],
    [/\bi (?:am|work as) (?:a |an )?([a-z][a-z\s'-]{2,50})\b/i, 'works_as', m => m[1]],
    [/\bi have (?:a |an )?([a-z][a-z\s'-]{1,40})\b/i, 'has', m => m[1]],
    [/\bi (?:like|love|enjoy) ([a-z][a-z\s'-]{1,70})\b/i, 'likes', m => m[1]],
    [/\bi (?:study|learn|am learning) ([a-z][a-z\s'-]{1,70})\b/i, 'studies', m => m[1]],
    [/\bi (?:want to|plan to|hope to) ([a-z][a-z\s'-]{1,80})\b/i, 'learning_goal', m => m[1]],
  ]

  for (const [regex, key, pick] of patterns) {
    const match = normalized.match(regex)
    const value = match ? cleanValue(pick(match).replace(/[.!?].*$/, '')) : null
    if (value && !SENSITIVE_KEY_RE.test(value)) {
      facts[key] = value
    }
  }

  return facts
}

export function mergeMemoryFacts(
  existing: LearnerMemoryKv,
  facts: Record<string, string>,
  source: LearnerMemoryEntry['source'],
  now = Date.now(),
): LearnerMemoryKv {
  const next: LearnerMemoryKv = { ...(existing || {}) }
  for (const [key, rawValue] of Object.entries(facts).slice(0, MAX_KEYS_PER_UPDATE)) {
    if (!isSafeKey(key)) continue
    const value = cleanValue(rawValue)
    if (!value) continue
    next[key] = {
      val: value,
      t: now,
      confidence: source === 'deterministic' ? 0.85 : 0.7,
      source,
    }
  }
  return next
}
