import { NextRequest, NextResponse } from 'next/server'
import { getRequestUserId } from '@/lib/server/session-auth'

const DEEPGRAM_SPEAK_URL = 'https://api.deepgram.com/v1/speak'
const DEFAULT_VOICE = 'aura-2-amalthea-en'

export async function POST(request: NextRequest) {
  if (!getRequestUserId(request)) {
    return NextResponse.json({ error: 'Identity required' }, { status: 401 })
  }

  const apiKey = process.env.DEEPGRAM_API_KEY?.trim()
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Voice synthesis is not configured' },
      { status: 503 },
    )
  }

  let body: { text?: unknown }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text) {
    return NextResponse.json({ error: 'Text is required' }, { status: 400 })
  }

  try {
    const url = new URL(DEEPGRAM_SPEAK_URL)
    url.searchParams.set('model', DEFAULT_VOICE)

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text }),
      cache: 'no-store',
    })

    if (!response.ok) {
      console.error('[Deepgram Speak] Request failed:', response.status)
      return NextResponse.json(
        { error: 'Unable to synthesize speech' },
        { status: 502 },
      )
    }

    const audio = await response.arrayBuffer()
    const contentType = response.headers.get('content-type') || 'audio/mpeg'
    return new NextResponse(audio, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-store, max-age=0',
      },
    })
  } catch (error) {
    console.error(
      '[Deepgram Speak] Request error:',
      error instanceof Error ? error.message : 'unknown error',
    )
    return NextResponse.json(
      { error: 'Unable to synthesize speech' },
      { status: 502 },
    )
  }
}
