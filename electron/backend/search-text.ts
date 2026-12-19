

export function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function escapeFtsPhrase(token: string): string {
  return `"${token.replace(/"/g, '""')}"`
}

export function extractSnippet(text: string, tokens: string[], maxLen = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  const lower = clean.toLowerCase()
  let hitPos = -1
  for (const tok of tokens) {
    const idx = lower.indexOf(tok.toLowerCase())
    if (idx !== -1 && (hitPos === -1 || idx < hitPos)) {
      hitPos = idx
    }
  }
  if (hitPos === -1 || clean.length <= maxLen) {
    return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean
  }
  const start = Math.max(0, hitPos - 36)
  const end = Math.min(clean.length, start + maxLen)
  const prefix = start > 0 ? '…' : ''
  const suffix = end < clean.length ? '…' : ''
  return `${prefix}${clean.slice(start, end)}${suffix}`
}

export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&')
}

export function collectJsonText(value: unknown, out: string[], budget = 8_000): void {
  if (out.join('\n').length >= budget) return
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed) out.push(trimmed.slice(0, 1_000))
    return
  }
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 60)) collectJsonText(item, out, budget)
    return
  }
  if (value && typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) {
      collectJsonText(item, out, budget)
    }
  }
}
