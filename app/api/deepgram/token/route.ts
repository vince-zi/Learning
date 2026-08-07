import { getRequestUserId } from '@/lib/server/session-auth'

const DEEPGRAM_GRANT_URL = 'https://api.deepgram.com/v1/auth/grant'

interface DeepgramGrantResponse {
  access_token?: string
  expires_in?: number
}

export async function POST(request: Request) {
  if (!getRequestUserId(request)) {
    return Response.json({ error: 'Identity required' }, { status: 401 })
  }

  const apiKey = process.env.DEEPGRAM_API_KEY?.trim()
  if (!apiKey) {
    return Response.json(
      { error: 'Voice agent is not configured' },
      { status: 503 },
    )
  }

  try {
    const grantResponse = await fetch(DEEPGRAM_GRANT_URL, {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
      },
      cache: 'no-store',
    })

    if (!grantResponse.ok) {
      console.error('[Deepgram Token] Grant request failed:', grantResponse.status)
      return Response.json(
        { error: 'Unable to start voice agent' },
        { status: 502 },
      )
    }

    const grant = await grantResponse.json() as DeepgramGrantResponse
    if (!grant.access_token) {
      console.error('[Deepgram Token] Grant response did not include an access token')
      return Response.json(
        { error: 'Unable to start voice agent' },
        { status: 502 },
      )
    }

    return new Response(grant.access_token, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, max-age=0',
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    console.error('[Deepgram Token] Grant request error:', error instanceof Error ? error.message : 'unknown error')
    return Response.json(
      { error: 'Unable to start voice agent' },
      { status: 502 },
    )
  }
}
