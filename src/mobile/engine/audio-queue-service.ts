/**
 * Stage A4 — Mixed TTS article + podcast continuous play queue.
 * Queue rows persist in `audio_play_queue`; natural completion advances to the next entry;
 * reordering / removal / current-entry tracking are deterministic and testable.
 */
import { hashUrl, normalizeArticleUrl, validatePodcastAudio } from '@/core'
import type { ArticleBlock } from '@/contracts/backend'
import type { MobileAudioKind, MobileAudioQueueRow, MobileRepository } from '@/mobile/storage'
import type { MobileAudioController } from './audio-controller'

export interface MobileAudioQueueItemInput {
  kind: MobileAudioKind
  title: string
  /** Article URL or podcast episode source page URL. */
  sourceUrl?: string
  /** TTS article uses `sourceUrl` as stable state key; podcasts require a validated https audio URL. */
  audioUrl?: string
  durationSec?: number
}

export interface MobileAudioQueueView {
  id: string
  audioUrl: string
  kind: MobileAudioKind
  title: string
  sourceUrl: string
  durationSec: number
  positionSec: number
  sortOrder: number
  isCurrent: boolean
  updatedAt: string
}

export interface MobileAudioQueuePlaybackOptions {
  rate?: number
  startIndex?: number
  skipFailed?: boolean
}

export interface MobileAudioQueuePlaybackResult {
  ok: boolean
  startedId?: string
  done?: boolean
  error?: string
}

function newQueueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `aq-${crypto.randomUUID()}`
  }
  return `aq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function rowToView(row: MobileAudioQueueRow): MobileAudioQueueView {
  return {
    id: row.id,
    audioUrl: row.audio_url,
    kind: row.kind,
    title: row.title,
    sourceUrl: row.source_url,
    durationSec: Number(row.duration_sec) || 0,
    positionSec: Number(row.position_sec) || 0,
    sortOrder: Number(row.sort_order) || 0,
    isCurrent: row.is_current === 1,
    updatedAt: row.updated_at,
  }
}

export async function listMobileAudioQueue(repo: MobileRepository): Promise<MobileAudioQueueView[]> {
  const rows = await repo.listAudioPlayQueue()
  return rows.map(rowToView)
}

export async function enqueueMobileAudioItem(
  repo: MobileRepository,
  input: MobileAudioQueueItemInput,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean; item?: MobileAudioQueueView; error?: string }> {
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 160) : ''
  if (!title) return { ok: false, error: 'Queue item title is required' }
  if (input.kind !== 'podcast' && input.kind !== 'article') {
    return { ok: false, error: 'Unsupported queue item kind' }
  }
  const sourceRaw = typeof input.sourceUrl === 'string' ? input.sourceUrl.trim() : ''
  const audioRaw = typeof input.audioUrl === 'string' ? input.audioUrl.trim() : ''
  let audioUrl = audioRaw || sourceRaw
  let sourceUrl = sourceRaw || audioRaw
  let durationSec = Number.isFinite(Number(input.durationSec)) ? Math.max(0, Math.round(Number(input.durationSec))) : 0

  if (input.kind === 'podcast') {
    if (!audioRaw) return { ok: false, error: 'Podcast audio URL is required' }
    const validated = validatePodcastAudio({ url: audioRaw, durationSec: input.durationSec })
    if (!validated) return { ok: false, error: 'Podcast audio URL failed safety validation' }
    audioUrl = validated.audioUrl
    durationSec = validated.audioDurationSec || durationSec
    if (sourceUrl && !/^https:\/\//i.test(sourceUrl)) sourceUrl = audioUrl
  } else {
    if (!sourceUrl) return { ok: false, error: 'Article URL is required' }
    try {
      sourceUrl = normalizeArticleUrl(sourceUrl)
    } catch {
      return { ok: false, error: 'Article URL is invalid' }
    }
    audioUrl = sourceUrl
  }

  const existing = await repo.listAudioPlayQueue()
  const nextOrder = existing.reduce((max, r) => Math.max(max, Number(r.sort_order) || 0), -1) + 1
  const row: MobileAudioQueueRow = {
    id: newQueueId(),
    audio_url: audioUrl,
    kind: input.kind,
    title,
    source_url: sourceUrl,
    duration_sec: durationSec,
    position_sec: 0,
    sort_order: nextOrder,
    is_current: 0,
    updated_at: nowIso,
  }
  await repo.upsertAudioQueueItem(row)
  return { ok: true, item: rowToView(row) }
}

export async function enqueueMobileArticleInQueue(
  repo: MobileRepository,
  input: { articleUrl: string; title: string },
  nowIso?: string,
): Promise<{ ok: boolean; item?: MobileAudioQueueView; error?: string }> {
  return enqueueMobileAudioItem(
    repo,
    { kind: 'article', title: input.title, sourceUrl: input.articleUrl },
    nowIso,
  )
}

export async function enqueueMobilePodcastInQueue(
  repo: MobileRepository,
  input: { audioUrl: string; title: string; articleUrl?: string; durationSec?: number },
  nowIso?: string,
): Promise<{ ok: boolean; item?: MobileAudioQueueView; error?: string }> {
  return enqueueMobileAudioItem(
    repo,
    {
      kind: 'podcast',
      title: input.title,
      audioUrl: input.audioUrl,
      sourceUrl: input.articleUrl,
      durationSec: input.durationSec,
    },
    nowIso,
  )
}

export async function removeMobileAudioQueueItem(
  repo: MobileRepository,
  id: string,
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean }> {
  const clean = typeof id === 'string' ? id.trim() : ''
  if (!clean) return { ok: false }
  await repo.deleteAudioQueueItem(clean)
  const remaining = await repo.listAudioPlayQueue()
  await reorderMobileAudioQueue(repo, remaining.map((r) => r.id), nowIso)
  return { ok: true }
}

export async function clearMobileAudioQueue(repo: MobileRepository): Promise<void> {
  await repo.clearAudioPlayQueue()
}

export async function reorderMobileAudioQueue(
  repo: MobileRepository,
  orderedIds: string[],
  nowIso: string = new Date().toISOString(),
): Promise<MobileAudioQueueView[]> {
  const rows = await repo.listAudioPlayQueue()
  const byId = new Map(rows.map((r) => [r.id, r]))
  const seen = new Set<string>()
  const ordered: MobileAudioQueueRow[] = []
  for (const rawId of orderedIds) {
    const id = typeof rawId === 'string' ? rawId : ''
    if (!id || seen.has(id)) continue
    const row = byId.get(id)
    if (!row) continue
    seen.add(id)
    ordered.push({ ...row, sort_order: ordered.length, updated_at: nowIso })
  }
  for (const row of rows) {
    if (seen.has(row.id)) continue
    ordered.push({ ...row, sort_order: ordered.length, updated_at: nowIso })
  }
  await repo.replaceAudioPlayQueue(ordered)
  return ordered.map(rowToView)
}

export async function moveMobileAudioQueueItem(
  repo: MobileRepository,
  id: string,
  delta: number,
  nowIso: string = new Date().toISOString(),
): Promise<MobileAudioQueueView[]> {
  const rows = await repo.listAudioPlayQueue()
  const ids = rows.map((r) => r.id)
  const from = ids.indexOf(id)
  if (from < 0) return rows.map(rowToView)
  const step = Math.sign(Number(delta) || 0)
  const to = Math.max(0, Math.min(ids.length - 1, from + step))
  if (to === from) return rows.map(rowToView)
  ids.splice(from, 1)
  ids.splice(to, 0, id)
  return reorderMobileAudioQueue(repo, ids, nowIso)
}

export async function markMobileAudioQueueCurrent(
  repo: MobileRepository,
  id: string | null,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const rows = await repo.listAudioPlayQueue()
  const next = rows.map((row) => ({
    ...row,
    is_current: row.id === id ? 1 : 0,
    updated_at: row.id === id || row.is_current === 1 ? nowIso : row.updated_at,
  }))
  await repo.replaceAudioPlayQueue(next)
}

export async function updateMobileAudioQueuePosition(
  repo: MobileRepository,
  id: string,
  positionSec: number,
  nowIso: string = new Date().toISOString(),
): Promise<void> {
  const rows = await repo.listAudioPlayQueue()
  const row = rows.find((r) => r.id === id)
  if (!row) return
  const safe = Math.max(0, Number.isFinite(positionSec) ? positionSec : 0)
  await repo.upsertAudioQueueItem({ ...row, position_sec: safe, updated_at: nowIso })
}

function parseBlocks(raw: string): ArticleBlock[] {
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ArticleBlock[]) : []
  } catch {
    return []
  }
}

export function extractParagraphsFromArticle(
  blocks: readonly ArticleBlock[],
  plainText: string,
): string[] {
  const paragraphs: string[] = []
  for (const block of blocks) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'list' && Array.isArray(block.items)) {
      const joined = block.items.map((i) => String(i ?? '').trim()).filter(Boolean).join(' ')
      if (joined) paragraphs.push(joined)
    } else if ('text' in block && typeof block.text === 'string') {
      const clean = block.text.trim()
      if (clean) paragraphs.push(clean)
    }
  }
  if (paragraphs.length > 0) return paragraphs
  return plainText
    .split(/\n{2,}|\r\n\r\n+/)
    .map((p) => p.trim())
    .filter(Boolean)
}

async function loadArticleParagraphs(repo: MobileRepository, articleUrl: string): Promise<string[] | null> {
  let normalized: string
  try {
    normalized = normalizeArticleUrl(articleUrl)
  } catch {
    return null
  }
  const article = await repo.getArticleCache(hashUrl(normalized))
  if (!article) return null
  return extractParagraphsFromArticle(parseBlocks(article.blocks_json), article.plain_text)
}

async function playQueueRow(
  repo: MobileRepository,
  controller: MobileAudioController,
  row: MobileAudioQueueRow,
  options: MobileAudioQueuePlaybackOptions,
): Promise<boolean> {
  await markMobileAudioQueueCurrent(repo, row.id, new Date().toISOString())
  if (row.kind === 'podcast') {
    return controller.startPodcast({
      audioUrl: row.audio_url,
      audioDurationSec: row.duration_sec > 0 ? row.duration_sec : undefined,
      title: row.title,
      articleUrl: row.source_url || undefined,
      rate: options.rate,
    })
  }
  const paragraphs = await loadArticleParagraphs(repo, row.source_url || row.audio_url)
  if (!paragraphs || paragraphs.length === 0) return false
  return controller.startTts({
    articleUrl: row.source_url || row.audio_url,
    title: row.title,
    paragraphs,
    startIndex: options.startIndex ?? Math.max(0, Math.floor(Number(row.position_sec) || 0)),
    rate: options.rate,
  })
}

/**
 * Start continuous playback from the current queue entry (or the first entry).
 * Binds the controller completion handler so finishing an item automatically plays the next.
 */
export async function startMobileAudioQueue(
  repo: MobileRepository,
  controller: MobileAudioController,
  options: MobileAudioQueuePlaybackOptions = {},
): Promise<MobileAudioQueuePlaybackResult> {
  const queue = await repo.listAudioPlayQueue()
  if (queue.length === 0) return { ok: false, error: 'Play queue is empty' }
  controller.setPlaybackCompleteHandler(async () => {
    await advanceMobileAudioQueue(repo, controller, options)
  })
  let index = queue.findIndex((r) => r.is_current === 1)
  if (index < 0) index = Math.max(0, Math.min(queue.length - 1, Number(options.startIndex ?? 0) || 0))
  for (let i = index; i < queue.length; i += 1) {
    const row = queue[i]!
    const started = await playQueueRow(repo, controller, row, i === index ? options : { ...options, startIndex: 0 })
    if (started) return { ok: true, startedId: row.id }
    if (!options.skipFailed) return { ok: false, error: 'Failed to start queue item' }
  }
  return { ok: false, error: 'No playable queue items' }
}

/** Called when the current item finishes naturally; advances to the next playable entry. */
export async function advanceMobileAudioQueue(
  repo: MobileRepository,
  controller: MobileAudioController,
  options: MobileAudioQueuePlaybackOptions = {},
): Promise<MobileAudioQueuePlaybackResult> {
  const queue = await repo.listAudioPlayQueue()
  if (queue.length === 0) return { ok: false, done: true }
  const currentIdx = queue.findIndex((r) => r.is_current === 1)
  const nowIso = new Date().toISOString()
  if (currentIdx >= 0) {
    const current = queue[currentIdx]!
    await repo.upsertAudioQueueItem({ ...current, is_current: 0, updated_at: nowIso })
  }
  const startIdx = currentIdx >= 0 ? currentIdx + 1 : 0
  for (let i = startIdx; i < queue.length; i += 1) {
    const next = queue[i]!
    if (next.id === queue[currentIdx]?.id) continue
    const started = await playQueueRow(repo, controller, next, { ...options, startIndex: 0 })
    if (started) return { ok: true, startedId: next.id }
    if (!options.skipFailed) return { ok: false, error: 'Failed to start next queue item' }
  }
  await markMobileAudioQueueCurrent(repo, null, nowIso)
  return { ok: false, done: true }
}
