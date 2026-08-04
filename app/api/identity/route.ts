import { NextResponse } from 'next/server'
import { attachAnonymousIdentityCookie, ensureAnonymousIdentity, readAnonymousIdentity } from '@/lib/server/anonymous-identity'
import { getServerClient } from '@/lib/db/supabase-server'

export async function GET(request: Request) {
  try {
    const existing = readAnonymousIdentity(request)
    const identity = existing || ensureAnonymousIdentity(request)

    if (!existing) {
      const supabase = getServerClient()
      const { error } = await supabase
        .from('users')
        .upsert({
          id: identity.userId,
          is_anonymous: true,
          last_active_at: new Date().toISOString(),
        }, { onConflict: 'id' })

      if (error) {
        console.error('[Identity API] User upsert failed:', error.message)
        return NextResponse.json({ error: 'User setup failed' }, { status: 500 })
      }
    }

    const response = NextResponse.json({ userId: identity.userId })
    return attachAnonymousIdentityCookie(response, identity)
  } catch (error: any) {
    console.error('[Identity API] Error:', error)
    return NextResponse.json({ error: error.message || 'Identity setup failed' }, { status: 500 })
  }
}
