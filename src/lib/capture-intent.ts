import type { DeepLinkRoute } from '@/contracts/r23'
import type { ClipIncomingPayload, ClipIntent } from '@/contracts/r37'
import { CLIP_QUOTE_MAX_LENGTH, CLIP_TITLE_MAX_LENGTH } from '@/contracts/r37'
import {
  isClipIntent,
  normalizeClipFeeds,
  normalizeClipSnapshotHtml,
  sanitizeClipText,
  validateClipPublicUrl,
} from './capture-clip'

export interface CaptureClipDraft {
  source: 'deeplink' | 'bridge'
  url: string
  title?: string
  quote?: string
  intent?: ClipIntent
  feeds?: string[]
  snapshotHtml?: string
}

export interface CaptureIntent {
  input: string
  title?: string
  clip?: CaptureClipDraft
}

let pendingIntent: CaptureIntent | null = null

function normalizeClipDraft(input: CaptureClipDraft | undefined): CaptureClipDraft | undefined {
  if (!input || typeof input !== 'object') return undefined
  const urlCheck = validateClipPublicUrl(input.url)
  if (!urlCheck.ok) return undefined
  const title = sanitizeClipText(input.title, CLIP_TITLE_MAX_LENGTH)
  const quote = sanitizeClipText(input.quote, CLIP_QUOTE_MAX_LENGTH)
  const feeds = normalizeClipFeeds(input.feeds)
  const snapshotHtml = normalizeClipSnapshotHtml(input.snapshotHtml)
  return {
    source: input.source === 'bridge' ? 'bridge' : 'deeplink',
    url: urlCheck.url,
    ...(title ? { title } : {}),
    ...(quote ? { quote } : {}),
    ...(isClipIntent(input.intent) ? { intent: input.intent } : {}),
    ...(feeds.length > 0 ? { feeds } : {}),
    ...(snapshotHtml ? { snapshotHtml } : {}),
  }
}

function normalizeCaptureIntent(intent: CaptureIntent): CaptureIntent | null {
  const input = typeof intent?.input === 'string' ? intent.input.trim() : ''
  if (!input) return null
  const title = sanitizeClipText(intent.title, CLIP_TITLE_MAX_LENGTH)
  const clip = normalizeClipDraft(intent.clip)
  return {
    input,
    ...(title ? { title } : {}),
    ...(clip ? { clip } : {}),
  }
}

/** 深度链接 `clip` 只登记预填意图，绝不写库或抓取页面；由导入面板挂载时消费一次。 */
export function setCaptureIntent(intent: CaptureIntent | null): void {
  pendingIntent = intent ? normalizeCaptureIntent(intent) : null
}

export function consumeCaptureIntent(): CaptureIntent | null {
  const intent = pendingIntent
  pendingIntent = null
  return intent
}

export function peekCaptureIntent(): CaptureIntent | null {
  return pendingIntent
}

/** 将 `glassnews://clip` 路由转为确认面板意图（保持原有 input/title 形状并附带富剪藏草稿）。 */
export function buildClipIntentFromRoute(route: Extract<DeepLinkRoute, { kind: 'clip' }>): CaptureIntent {
  const clip: CaptureClipDraft = {
    source: 'deeplink',
    url: route.url,
    ...(route.title ? { title: route.title } : {}),
    ...(route.quote ? { quote: route.quote } : {}),
    ...(route.intent ? { intent: route.intent } : {}),
    ...(route.feed ? { feeds: [route.feed] } : {}),
  }
  return normalizeCaptureIntent({
    input: route.url,
    ...(route.title ? { title: route.title } : {}),
    clip,
  }) ?? { input: String(route.url ?? '').trim() }
}

/** 将本机回环桥待确认剪藏转为同一套确认面板意图。 */
export function buildClipIntentFromBridge(payload: ClipIncomingPayload): CaptureIntent | null {
  if (!payload || typeof payload.url !== 'string') return null
  const clip: CaptureClipDraft = {
    source: 'bridge',
    url: payload.url,
    ...(payload.title ? { title: payload.title } : {}),
    ...(payload.quote ? { quote: payload.quote } : {}),
    ...(isClipIntent(payload.intent) ? { intent: payload.intent } : {}),
    ...(Array.isArray(payload.feeds) && payload.feeds.length > 0 ? { feeds: payload.feeds } : {}),
    ...(payload.snapshotHtml ? { snapshotHtml: payload.snapshotHtml } : {}),
  }
  return normalizeCaptureIntent({
    input: payload.url,
    ...(payload.title ? { title: payload.title } : {}),
    clip,
  })
}
