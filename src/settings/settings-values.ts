

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function pickOne<T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const u = new URL(value)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export function isValidProxyUrl(value: string): boolean {
  try {
    const u = new URL(value.trim())
    const allowed = ['http:', 'https:', 'socks5:', 'socks4:']
    return allowed.includes(u.protocol) && Boolean(u.hostname)
  } catch {
    return false
  }
}
