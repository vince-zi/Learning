// ============================================================
// Server helper: session ownership checks
// ============================================================

import { NextResponse } from 'next/server'

export type SessionAuthResult =
  | { ok: true; session: any; userId: string }
  | { ok: false; response: NextResponse }

function normalizeUserId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function getRequestUserId(request: Request, bodyUserId?: unknown): string | null {
  const fromBody = normalizeUserId(bodyUserId)
  if (fromBody) return fromBody

  const fromHeader = normalizeUserId(request.headers.get('x-learniny-user-id'))
  if (fromHeader) return fromHeader

  try {
    const url = new URL(request.url)
    return normalizeUserId(url.searchParams.get('userId'))
  } catch {
    return null
  }
}

export async function requireSessionOwner(
  supabase: any,
  sessionId: unknown,
  requestUserId: unknown,
): Promise<SessionAuthResult> {
  const normalizedSessionId = normalizeUserId(sessionId)
  if (!normalizedSessionId) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'sessionId required' }, { status: 400 }),
    }
  }

  const normalizedUserId = normalizeUserId(requestUserId)
  if (!normalizedUserId) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'userId required for session access' }, { status: 401 }),
    }
  }

  const { data: session, error } = await supabase
    .from('learning_sessions')
    .select('*')
    .eq('id', normalizedSessionId)
    .single()

  if (error || !session) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Session not found' }, { status: 404 }),
    }
  }

  if (session.user_id !== normalizedUserId) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Forbidden: session does not belong to user' }, { status: 403 }),
    }
  }

  return { ok: true, session, userId: normalizedUserId }
}
