'use client'

/**
 * Silent demo auto-login — the only way into the app (zero auth friction,
 * no login/signup UI anywhere). Shared by the app-shell boot flow and the
 * landing / marketing "Enter App" CTAs.
 *
 * Retries up to 3 attempts (immediate, +2s, +4s). On success stores the
 * token pair + user in the existing zustand auth store and routes to the
 * dashboard. Returns true on success, false after all retries fail.
 */
import { useAuthStore, type AuthUser } from '@/stores/auth-store'
import { navigate } from '@/lib/hash-router'
import { ensureSocket } from '@/lib/socket'

const DEMO_RETRY_DELAYS_MS = [0, 2000, 4000]

export async function runDemoLogin(): Promise<boolean> {
  const { accessToken, user } = useAuthStore.getState()
  if (accessToken && user) return true
  for (let i = 0; i < DEMO_RETRY_DELAYS_MS.length; i++) {
    if (DEMO_RETRY_DELAYS_MS[i] > 0) await new Promise(r => setTimeout(r, DEMO_RETRY_DELAYS_MS[i]))
    try {
      const res = await fetch('/api/auth/demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
      if (!res.ok) throw new Error(`demo auth failed: HTTP ${res.status}`)
      const data = await res.json()
      if (!data?.accessToken || !data?.user) throw new Error('demo auth: missing token payload')
      const authUser: AuthUser = {
        id: data.user.id,
        email: data.user.email,
        name: data.user.name,
        role: data.user.role === 'ADMIN' ? 'ADMIN' : 'USER',
        avatarUrl: data.user.avatarUrl ?? null,
      }
      useAuthStore.getState().setTokens(data.accessToken, data.refreshToken ?? '', authUser)
      ensureSocket()
      navigate('/dashboard', { replace: true })
      return true
    } catch {
      // retry with backoff; fall through after final attempt
    }
  }
  return false
}
