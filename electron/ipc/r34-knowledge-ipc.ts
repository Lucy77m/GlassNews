import { ipcMain, type WebContents } from 'electron'
import type {
  ContextRecallInput,
  FramingBriefInput,
  FramingLensInput,
  HighlightReviewActInput,
  HighlightReviewActResult,
  HighlightReviewAction,
  HighlightReviewListInput,
  HighlightReviewQueueResult,
} from '../../src/contracts/r34'
import { captureDatabaseCancellation, getDatabase } from '../backend/database'
import { queryContextRecallInSlices } from '../backend/context-recall'
import { generateFramingBrief } from '../backend/framing-ai'
import { buildTopicFramingLens } from '../backend/framing-lens'
import { actOnHighlightReview, listDailyHighlightReview } from '../backend/highlight-review'
import { asRecord } from '../desktop-settings'
import { readDecryptedCredential, readStoredSettings } from '../settings-service'
import type { MainIpcContext } from './types'

const VALID_REVIEW_ACTIONS = new Set<HighlightReviewAction>([
  'remembered',
  'snooze_1d',
  'mute',
  'unmute',
])

function bounded(value: unknown, maxLen = 240): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : ''
}

function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, Math.floor(num)))
}

function sanitizeFramingInput(raw: unknown): FramingLensInput {
  const rec = asRecord(raw)
  return {
    topicId: bounded(rec.topicId, 200),
    ...(typeof rec.collapseReprints === 'boolean' ? { collapseReprints: rec.collapseReprints } : {}),
  }
}

function sanitizeFramingBriefInput(raw: unknown): FramingBriefInput {
  const rec = asRecord(raw)
  return {
    topicId: bounded(rec.topicId, 200),
    ...(typeof rec.collapseReprints === 'boolean' ? { collapseReprints: rec.collapseReprints } : {}),
    ...(rec.abort === true ? { abort: true } : {}),
  }
}

function sanitizeRecallInput(raw: unknown): ContextRecallInput {
  const rec = asRecord(raw)
  const keywords = Array.isArray(rec.keywords)
    ? rec.keywords
        .filter((k): k is string => typeof k === 'string')
        .map((k) => k.trim().slice(0, 64))
        .filter(Boolean)
        .slice(0, 12)
    : undefined
  return {
    ...(bounded(rec.topicId, 200) ? { topicId: bounded(rec.topicId, 200) } : {}),
    ...(bounded(rec.articleUrl, 2048) ? { articleUrl: bounded(rec.articleUrl, 2048) } : {}),
    ...(bounded(rec.headline, 400) ? { headline: bounded(rec.headline, 400) } : {}),
    ...(bounded(rec.summary, 1000) ? { summary: bounded(rec.summary, 1000) } : {}),
    ...(keywords?.length ? { keywords } : {}),
    limit: boundedInt(rec.limit, 1, 12, 6),
  }
}

function sanitizeReviewListInput(raw: unknown): HighlightReviewListInput {
  const rec = asRecord(raw)
  return {
    limit: boundedInt(rec.limit, 1, 20, 3),
    includeMuted: rec.includeMuted === true,
  }
}

function sanitizeReviewActInput(raw: unknown): HighlightReviewActInput | null {
  const rec = asRecord(raw)
  const id = bounded(rec.id, 120)
  const action = rec.action as HighlightReviewAction
  if (!id || !VALID_REVIEW_ACTIONS.has(action)) return null
  return { id, action }
}

/**
 * R34 受控桌面 IPC（仅 5 个通道，经 registerTrustedIpc 统一校验 sender）。
 * 既有 266 个通道名零删改，electron/main.ts 零扩容。
 */
export function registerR34KnowledgeIpc(ctx: MainIpcContext): void {
  const latestArticle = new WeakMap<WebContents, symbol>()
  const latestTopic = new WeakMap<WebContents, symbol>()
  ipcMain.handle('r34:framing-lens', (_event, raw: unknown) => {
    const input = sanitizeFramingInput(raw)
    if (!input.topicId) return null
    return buildTopicFramingLens(getDatabase(), input.topicId, {
      collapseReprints: input.collapseReprints,
    })
  })

  ipcMain.handle('r34:framing-brief', (_event, raw: unknown) => {
    const input = sanitizeFramingBriefInput(raw)
    return generateFramingBrief(getDatabase(), input, {
      settings: readStoredSettings(),
      secretLookup: (providerId) => readDecryptedCredential(providerId),
    })
  })

  ipcMain.handle('r34:context-recall', ({ sender }, raw: unknown) => {
    const input = sanitizeRecallInput(raw)
    const surface = input.articleUrl ? latestArticle : input.topicId ? latestTopic : null
    const ticket = Symbol()
    surface?.set(sender, ticket)
    const cancelled = captureDatabaseCancellation(() =>
      ctx.isQuitting || ctx.backupRestoreInFlight || sender.isDestroyed() ||
      (surface !== null && surface.get(sender) !== ticket))
    return queryContextRecallInSlices(getDatabase(), input, cancelled)
  })

  ipcMain.handle('r34:highlight-review-list', (_event, raw: unknown): HighlightReviewQueueResult => {
    const input = sanitizeReviewListInput(raw)
    return listDailyHighlightReview(getDatabase(), input)
  })

  ipcMain.handle('r34:highlight-review-act', (_event, raw: unknown): HighlightReviewActResult => {
    const input = sanitizeReviewActInput(raw)
    if (!input) {
      return { ok: false, id: '', action: 'remembered', error: 'invalid-highlight-review-input' }
    }
    return actOnHighlightReview(getDatabase(), input)
  })
}
