import type { LocalDataEnvelope } from '@/core/models/weakness'

export const LOCAL_DATA_SCHEMA_VERSION = 2 as const

export function createLocalDataEnvelope<T>(data: T, userId: string | null, now = new Date()): LocalDataEnvelope<T> {
  return {
    schemaVersion: LOCAL_DATA_SCHEMA_VERSION,
    userId,
    updatedAt: now.toISOString(),
    data,
  }
}

export interface LocalMigrationResult<T> {
  envelope: LocalDataEnvelope<T> | null
  migrated: boolean
  sourceVersion: number | null
  reason?: 'missing' | 'invalid' | 'user-mismatch' | 'unsupported-version'
}

/**
 * Normalize versioned local data without deleting the original value.
 * Unscoped legacy values are not trusted once an identity is known.
 */
export function migrateLocalData<T>(
  raw: unknown,
  userId: string | null,
  fallback: T,
  now = new Date(),
): LocalMigrationResult<T> {
  if (!raw || typeof raw !== 'object') {
    return { envelope: null, migrated: false, sourceVersion: null, reason: 'missing' }
  }

  const candidate = raw as Record<string, unknown>
  const sourceVersion = typeof candidate.schemaVersion === 'number'
    ? candidate.schemaVersion
    : typeof candidate.version === 'number'
      ? candidate.version
      : 1
  const candidateUserId = typeof candidate.userId === 'string' ? candidate.userId : null

  if (userId && candidateUserId && candidateUserId !== userId) {
    return { envelope: null, migrated: false, sourceVersion, reason: 'user-mismatch' }
  }
  if (userId && !candidateUserId) {
    return { envelope: null, migrated: false, sourceVersion, reason: 'user-mismatch' }
  }

  const data = 'data' in candidate ? candidate.data : candidate.state
  if (data === undefined) {
    return { envelope: null, migrated: false, sourceVersion, reason: 'invalid' }
  }
  if (sourceVersion > LOCAL_DATA_SCHEMA_VERSION) {
    return { envelope: null, migrated: false, sourceVersion, reason: 'unsupported-version' }
  }

  return {
    envelope: createLocalDataEnvelope(data as T, userId || candidateUserId, now),
    migrated: sourceVersion !== LOCAL_DATA_SCHEMA_VERSION,
    sourceVersion,
  }
}

export function migrateUserStoreState(raw: unknown): Record<string, unknown> {
  const candidate = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const state = candidate.state && typeof candidate.state === 'object'
    ? candidate.state as Record<string, unknown>
    : candidate
  const mistakes = Array.isArray(state.mistakes)
    ? state.mistakes.filter(item => item && typeof item === 'object').map(item => {
        const mistake = item as Record<string, unknown>
        return {
          ...mistake,
          status: mistake.status === 'mastered' ? 'mastered' : 'chaos',
        }
      })
    : []

  return {
    ...state,
    mistakes,
  }
}

