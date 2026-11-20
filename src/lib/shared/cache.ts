/**
 * CacheStore — TTL cache abstraction.
 *  - MemoryCacheStore: sandbox default (single process).
 *  - RedisCacheStore: production (quotes, rate-limits, pub/sub) via REDIS_URL.
 * Same interface, swappable without touching business logic.
 */

export interface CacheStore {
  get<T>(key: string): Promise<T | null>
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>
  del(key: string): Promise<void>
  /** atomically add and return the new value */
  incr(key: string, ttlSeconds: number): Promise<number>
  healthy(): boolean
}

interface Entry {
  value: unknown
  expiresAt: number
}

export class MemoryCacheStore implements CacheStore {
  private store = new Map<string, Entry>()

  async get<T>(key: string): Promise<T | null> {
    const e = this.store.get(key)
    if (!e) return null
    if (e.expiresAt < Date.now()) {
      this.store.delete(key)
      return null
    }
    return e.value as T
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 })
    if (this.store.size > 5000) this.sweep()
  }

  async del(key: string): Promise<void> {
    this.store.delete(key)
  }

  async incr(key: string, ttlSeconds: number): Promise<number> {
    const cur = (await this.get<number>(key)) ?? 0
    const next = cur + 1
    const existing = this.store.get(key)
    const expiresAt = existing && existing.expiresAt > Date.now() ? existing.expiresAt : Date.now() + ttlSeconds * 1000
    this.store.set(key, { value: next, expiresAt })
    return next
  }

  healthy(): boolean {
    return true
  }

  private sweep() {
    const now = Date.now()
    for (const [k, e] of this.store) if (e.expiresAt < now) this.store.delete(k)
  }

  get size(): number {
    return this.store.size
  }
}

/** Redis-backed store used when REDIS_URL is configured (production). */
export class RedisCacheStore implements CacheStore {
  constructor(private redis: any) {}

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.redis.get(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds)
  }

  async del(key: string): Promise<void> {
    await this.redis.del(key)
  }

  async incr(key: string, ttlSeconds: number): Promise<number> {
    const n = await this.redis.incr(key)
    if (n === 1) await this.redis.expire(key, ttlSeconds)
    return n
  }

  healthy(): boolean {
    return this.redis.status === 'ready'
  }
}

let store: CacheStore | null = null

export function getCache(): CacheStore {
  if (!store) store = new MemoryCacheStore()
  return store
}

export function setCache(s: CacheStore) {
  store = s
}

/**
 * Redis-backed store factory (production). In the sandbox we stay in-memory,
 * so ioredis is required lazily and only when REDIS_URL is set.
 */
export async function createCacheFromEnv(): Promise<CacheStore> {
  const url = process.env.REDIS_URL
  if (!url) return new MemoryCacheStore()
  try {
    // lazy import keeps the sandbox dependency-free
    const mod = await import('ioredis' as string).catch(() => null)
    if (!mod) return new MemoryCacheStore()
    const RedisCtor = (mod as any).default ?? (mod as any)
    const redis = new RedisCtor(url, { maxRetriesPerRequest: 2, lazyConnect: false })
    const wrapped = new RedisCacheStore(redis)
    // fall back to memory if redis can't connect
    const probe = await new Promise<boolean>(resolve => {
      redis.on('ready', () => resolve(true))
      redis.on('error', () => resolve(false))
      setTimeout(() => resolve(redis.status === 'ready'), 2500)
    })
    return probe ? wrapped : new MemoryCacheStore()
  } catch {
    return new MemoryCacheStore()
  }
}
