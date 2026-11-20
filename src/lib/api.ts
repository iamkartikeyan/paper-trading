'use client'

/**
 * API client with automatic access-token refresh on 401.
 */
import { useAuthStore } from '@/stores/auth-store'

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public data?: any
  ) {
    super(message)
  }
}

let refreshing: Promise<boolean> | null = null

async function tryRefresh(): Promise<boolean> {
  const { refreshToken, setTokens, logout } = useAuthStore.getState()
  if (!refreshToken) return false
  try {
    const res = await fetch('/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    })
    if (!res.ok) {
      logout()
      return false
    }
    const data = await res.json()
    setTokens(data.accessToken, data.refreshToken, data.user)
    return true
  } catch {
    return false
  }
}

export async function api<T = any>(
  path: string,
  init: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const { idempotencyKey, headers, ...rest } = init
  const token = useAuthStore.getState().accessToken

  const doFetch = (): Promise<Response> =>
    fetch(path, {
      ...rest,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        ...(headers as Record<string, string>),
      },
    })

  let res = await doFetch()

  if (res.status === 401 && token && !path.startsWith('/api/auth/login')) {
    // single-flight refresh
    refreshing = refreshing ?? tryRefresh().finally(() => {
      refreshing = null
    })
    const refreshed = await refreshing
    if (refreshed) {
      res = await doFetch()
    }
  }

  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(res.status, body?.error?.code ?? 'UNKNOWN', body?.error?.message ?? `Request failed (${res.status})`, body)
  }
  return body as T
}

export function genIdempotencyKey(): string {
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}
