import { NextRequest, NextResponse } from 'next/server'
import { getRequestUserId } from '@/lib/server/session-auth'

const DEEPGRAM_LISTEN_URL = 'https://api.deepgram.com/v1/listen'
const STT_MODEL = 'nova-3'

export async function POST(request: NextRequest) {
  if (!getRequestUserId(request)) {
    return NextResponse.json({ error: 'Identity required' }, { status: 401 })
  }

  const apiKey = process.env.DEEPGRAM_API_KEY?.trim()
  if (!apiKey) {
    return NextResponse.json(
      { error: 'Speech recognition is not configured' },
      { status: 503 },
    )
  }

  let file: File | null = null
  try {
    const formData = await request.formData()
    const candidate = formData.get('file')
    if (candidate instanceof File) file = candidate
  } catch {
    return NextResponse.json({ error: 'Invalid multipart body' }, { status: 400 })
  }

  if (!file) {
    return NextResponse.json({ error: 'No audio file provided' }, { status: 400 })
  }

  try {
    const url = new URL(DEEPGRAM_LISTEN_URL)
    url.searchParams.set('model', STT_MODEL)
    url.searchParams.set('smart_format', 'true')
    url.searchParams.set('language', 'en')
    url.searchParams.set('punctuate', 'true')

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': file.type || 'audio/webm',
      },
      body: await file.arrayBuffer(),
      cache: 'no-store',
    })

    if (!response.ok) {
      console.error('[Deepgram Listen] Request failed:', response.status)
      return NextResponse.json(
        { error: 'Unable to transcribe audio' },
        { status: 502 },
      )
    }

    const data = (await response.json()) as {
      results?: {
        channels?: Array<{ alternatives?: Array<{ transcript?: string }> }>
      }
    }
    const transcript = data?.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? ''
    return NextResponse.json({ text: transcript })
  } catch (error) {
    console.error(
      '[Deepgram Listen] Request error:',
      error instanceof Error ? error.message : 'unknown error',
    )
    return NextResponse.json(
      { error: 'Unable to transcribe audio' },
      { status: 502 },
    )
  }
}
