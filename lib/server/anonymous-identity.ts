import { createHmac, randomUUID, timingSafeEqual } from 'crypto'
import { NextResponse } from 'next/server'

const COOKIE_NAME = 'learniny_identity'
const MAX_AGE_SECONDS = 60 * 60 * 24 * 180

export type AnonymousIdentity = {
  userId: string
  expiresAt: number
}

function getIdentitySecret() {
  const secret = process.env.LEARNINY_IDENTITY_SECRET
  if (!secret) {
    throw new Error('LEARNINY_IDENTITY_SECRET is required')
  }
  return secret
}

function base64Url(input: string) {
  return Buffer.from(input, 'utf8').toString('base64url')
}

function sign(payload: string) {
  return createHmac('sha256', getIdentitySecret()).update(payload).digest('base64url')
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

function readCookie(request: Request, name: string) {
  const cookie = request.headers.get('cookie') || ''
  const parts = cookie.split(';').map(part => part.trim())
  const match = parts.find(part => part.startsWith(`${name}=`))
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null
}

export function createAnonymousIdentity(): AnonymousIdentity {
  return {
    userId: `anon_${randomUUID()}`,
    expiresAt: Date.now() + MAX_AGE_SECONDS * 1000,
  }
}

export function encodeAnonymousIdentity(identity: AnonymousIdentity) {
  const payload = base64Url(JSON.stringify(identity))
  return `${payload}.${sign(payload)}`
}

export function readAnonymousIdentity(request: Request): AnonymousIdentity | null {
  const token = readCookie(request, COOKIE_NAME)
  if (!token) return null

  const [payload, signature] = token.split('.')
  if (!payload || !signature || !safeEqual(sign(payload), signature)) {
    return null
  }

  try {
    const identity = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AnonymousIdentity
    if (!identity.userId || (!identity.userId.startsWith('anon_') && !identity.userId.startsWith('user_'))) return null
    if (!identity.expiresAt || identity.expiresAt < Date.now()) return null
    return identity
  } catch {
    return null
  }
}

export function ensureAnonymousIdentity(request: Request) {
  return readAnonymousIdentity(request) || createAnonymousIdentity()
}

export function attachAnonymousIdentityCookie(response: NextResponse, identity: AnonymousIdentity) {
  response.cookies.set({
    name: COOKIE_NAME,
    value: encodeAnonymousIdentity(identity),
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE_SECONDS,
  })
  return response
}
