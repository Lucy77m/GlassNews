import { fetchJson, fetchText, type NetRequestOptions } from '../../../../src/core/http-fetch'
import type { AdapterContext } from '../types'

export function asArray(val: unknown): unknown[] {
  return Array.isArray(val) ? val : []
}

export function asRecord(val: unknown): Record<string, unknown> {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : {}
}

export function asString(val: unknown): string {
  if (typeof val === 'string') return val.trim()
  if (typeof val === 'number' && Number.isFinite(val)) return String(val)
  return ''
}

export function asNumber(val: unknown, fallback = 0): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val
  if (typeof val === 'string') {
    const parsed = Number(val)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

export function decodeHtmlText(input: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    mdash: '—',
    ndash: '–',
    hellip: '…',
    lsquo: '‘',
    rsquo: '’',
    ldquo: '“',
    rdquo: '”',
  }
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-fA-F]+);/g, (full, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : full
    })
    .replace(/&#(\d+);/g, (full, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : full
    })
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => named[name] ?? full)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function toIsoTimestamp(val: unknown, fallback?: Date): string {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    const ms = val > 1e12 ? val : val * 1000
    return new Date(ms).toISOString()
  }
  if (typeof val === 'string' && val.trim()) {
    const numeric = Number(val.trim())
    if (Number.isFinite(numeric) && numeric > 1_000_000_000) {
      const ms = numeric > 1e12 ? numeric : numeric * 1000
      return new Date(ms).toISOString()
    }
    const parsed = Date.parse(val.trim())
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString()
    }
  }
  return (fallback ?? new Date()).toISOString()
}

export function netOptionsFromCtx(
  ctx: AdapterContext | undefined,
  headers?: Record<string, string>,
): NetRequestOptions {
  return {
    fetchImpl: ctx?.fetchImpl,
    timeoutMs: ctx?.timeoutMs,
    retries: ctx?.retries,
    headers,
  }
}

export async function getJson<T = unknown>(
  url: string,
  ctx: AdapterContext | undefined,
  headers?: Record<string, string>,
): Promise<T> {
  return fetchJson<T>(url, netOptionsFromCtx(ctx, headers))
}

export async function postJson<T = unknown>(
  url: string,
  bodyObj: unknown,
  ctx: AdapterContext | undefined,
  headers?: Record<string, string>,
): Promise<T> {
  const text = await fetchText(url, {
    ...netOptionsFromCtx(ctx, {
      'Content-Type': 'application/json',
      ...headers,
    }),
    method: 'POST',
    body: JSON.stringify(bodyObj),
  })
  return JSON.parse(text.trim()) as T
}

export async function getText(
  url: string,
  ctx: AdapterContext | undefined,
  headers?: Record<string, string>,
): Promise<string> {
  return fetchText(url, netOptionsFromCtx(ctx, headers))
}

export function normalizeRankEngagement(rank: number, rawHeat?: number): number {
  if (typeof rawHeat === 'number' && Number.isFinite(rawHeat) && rawHeat > 0) {
    return Math.round(rawHeat)
  }
  return Math.max(10, 1000 - rank * 15)
}
