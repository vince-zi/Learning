import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POST } from '../app/api/deepgram/token/route'
import { encodeAnonymousIdentity } from '../lib/server/anonymous-identity'

const originalApiKey = process.env.DEEPGRAM_API_KEY
const originalIdentitySecret = process.env.LEARNINY_IDENTITY_SECRET

function authenticatedRequest(): Request {
  const identity = encodeAnonymousIdentity({
    userId: 'anon_voice_test',
    expiresAt: Date.now() + 60_000,
  })
  return new Request('http://localhost/api/deepgram/token', {
    method: 'POST',
    headers: { Cookie: `learniny_identity=${identity}` },
  })
}

describe('Deepgram temporary token route', () => {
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

  it('rejects callers without a signed Learniny identity', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const response = await POST(new Request('http://localhost/api/deepgram/token', { method: 'POST' }))

    expect(response.status).toBe(401)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('keeps the long-lived key server-side and returns only the short-lived token', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      access_token: 'temporary.jwt.token',
      expires_in: 30,
    }), { status: 200 }))

    const response = await POST(authenticatedRequest())

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('temporary.jwt.token')
    expect(response.headers.get('cache-control')).toContain('no-store')
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://api.deepgram.com/v1/auth/grant',
      expect.objectContaining({
        method: 'POST',
        headers: { Authorization: 'Token test-deepgram-key' },
        cache: 'no-store',
      }),
    )
  })

  it('fails safely when the server key is not configured', async () => {
    delete process.env.DEEPGRAM_API_KEY
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const response = await POST(authenticatedRequest())

    expect(response.status).toBe(503)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})
