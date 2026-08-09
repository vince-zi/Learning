import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST as speakPOST } from '../app/api/voice/speak/route'
import { POST as transcribePOST } from '../app/api/voice/transcribe/route'
import { encodeAnonymousIdentity } from '../lib/server/anonymous-identity'

const originalApiKey = process.env.DEEPGRAM_API_KEY
const originalIdentitySecret = process.env.LEARNINY_IDENTITY_SECRET

type NextRequestInit = ConstructorParameters<typeof NextRequest>[1]

function authenticatedRequest(url: string, init?: NextRequestInit): NextRequest {
  const identity = encodeAnonymousIdentity({
    userId: 'anon_voice_test',
    expiresAt: Date.now() + 60_000,
  })
  return new NextRequest(url, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Cookie: `learniny_identity=${identity}`,
    },
  })
}

describe('Deepgram voice proxy routes', () => {
  beforeEach(() => {
    process.env.LEARNINY_IDENTITY_SECRET = 'test-identity-secret-that-is-long-enough'
    process.env.DEEPGRAM_API_KEY = 'test-deepgram-key'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (originalApiKey === undefined) delete process.env.DEEPGRAM_API_KEY
    else process.env.DEEPGRAM_API_KEY = originalApiKey
    if (originalIdentitySecret === undefined) delete process.env.LEARNINY_IDENTITY_SECRET
    else process.env.LEARNINY_IDENTITY_SECRET = originalIdentitySecret
  })

  describe('POST /api/voice/speak', () => {
    it('rejects callers without a signed Learniny identity', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const response = await speakPOST(
        new NextRequest('http://localhost/api/voice/speak', {
          method: 'POST',
          body: JSON.stringify({ text: 'hello' }),
        }),
      )

      expect(response.status).toBe(401)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('fails safely when the server key is not configured', async () => {
      delete process.env.DEEPGRAM_API_KEY
      const fetchSpy = vi.spyOn(globalThis, 'fetch')

      const response = await speakPOST(
        authenticatedRequest('http://localhost/api/voice/speak', {
          method: 'POST',
          body: JSON.stringify({ text: 'hello' }),
        }),
      )

      expect(response.status).toBe(503)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('rejects requests without text', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const response = await speakPOST(
        authenticatedRequest('http://localhost/api/voice/speak', {
          method: 'POST',
          body: JSON.stringify({}),
        }),
      )

      expect(response.status).toBe(400)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('keeps the long-lived key server-side and streams back the synthesized audio', async () => {
      const audioBytes = new Uint8Array([0xff, 0xf3, 0x04, 0x02])
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(audioBytes, {
          status: 200,
          headers: { 'Content-Type': 'audio/mpeg' },
        }),
      )

      const response = await speakPOST(
        authenticatedRequest('http://localhost/api/voice/speak', {
          method: 'POST',
          body: JSON.stringify({ text: 'Hello world' }),
        }),
      )

      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toBe('audio/mpeg')
      const returned = new Uint8Array(await response.arrayBuffer())
      expect(returned).toEqual(audioBytes)

      const [callUrl, callInit] = fetchSpy.mock.calls[0]
      expect(String(callUrl)).toContain('https://api.deepgram.com/v1/speak?model=aura-2-amalthea-en')
      expect(callInit).toMatchObject({
        method: 'POST',
        cache: 'no-store',
        body: JSON.stringify({ text: 'Hello world' }),
        headers: { Authorization: 'Token test-deepgram-key', 'Content-Type': 'application/json' },
      })
    })
  })

  describe('POST /api/voice/transcribe', () => {
    function audioForm(): FormData {
      const form = new FormData()
      form.append(
        'file',
        new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], 'speech.webm', { type: 'audio/webm' }),
      )
      return form
    }

    it('rejects callers without a signed Learniny identity', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const response = await transcribePOST(
        new NextRequest('http://localhost/api/voice/transcribe', {
          method: 'POST',
          body: audioForm(),
        }),
      )

      expect(response.status).toBe(401)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('fails safely when the server key is not configured', async () => {
      delete process.env.DEEPGRAM_API_KEY
      const fetchSpy = vi.spyOn(globalThis, 'fetch')

      const response = await transcribePOST(
        authenticatedRequest('http://localhost/api/voice/transcribe', {
          method: 'POST',
          body: audioForm(),
        }),
      )

      expect(response.status).toBe(503)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('rejects requests without an audio file', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch')
      const emptyForm = new FormData()

      const response = await transcribePOST(
        authenticatedRequest('http://localhost/api/voice/transcribe', {
          method: 'POST',
          body: emptyForm,
        }),
      )

      expect(response.status).toBe(400)
      expect(fetchSpy).not.toHaveBeenCalled()
    })

    it('keeps the long-lived key server-side and returns the transcript text', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            results: {
              channels: [{ alternatives: [{ transcript: 'Hello world' }] }],
            },
          }),
          { status: 200 },
        ),
      )

      const response = await transcribePOST(
        authenticatedRequest('http://localhost/api/voice/transcribe', {
          method: 'POST',
          body: audioForm(),
        }),
      )

      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ text: 'Hello world' })

      const [callUrl, callInit] = fetchSpy.mock.calls[0]
      expect(String(callUrl)).toContain('https://api.deepgram.com/v1/listen?model=nova-3')
      expect(callInit).toMatchObject({
        method: 'POST',
        cache: 'no-store',
        headers: { Authorization: 'Token test-deepgram-key', 'Content-Type': 'audio/webm' },
      })
    })
  })
})
