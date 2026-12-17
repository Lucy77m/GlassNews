import type { DatabaseSync } from 'node:sqlite'
import type { NetworkMode, RegionTag, TopicCategory } from '../../src/contracts/glassnews'
import type { CandidateIndex } from './clustering'
import { db as runtimeDb, savePublisherBatch, sourceFromRawItem } from './source-utils'
import { loadMatchCandidates, saveSource, updateMetrics } from './topic-store'
import { captureAdapterBoard, recordAdapterBoardObservation, type BoardObservation } from './lifecycle'
import { recordTopicObservations, type ObservedSource } from './observation-history'
import { writeSnapshot } from './snapshots'
import { refreshProvenanceForTopics } from './rumor-engine'
import { applySourceAudioColumns, validatePodcastAudio } from './podcast-audio'

export interface WatchIngestItem {
  id?: string
  title: string
  url: string
  excerpt?: string
  publishedAt?: string
  /** R21：播客音频附件（仅 https 公网 + 音频 MIME/扩展名白名单入库）。 */
  audioUrl?: string
  audioMime?: string
  audioDurationSec?: number
}

export interface IngestWatchItemsOptions {
  boardKey: string
  sourceLabel: string
  region: RegionTag
  networkTier: NetworkMode
  category: Exclude<TopicCategory, 'all'>
  items: WatchIngestItem[]
  sensitivity?: number
  batch?: { current?: CandidateIndex }
  now?: Date
  dbInfo?: DatabaseSync
}

export interface IngestWatchItemsResult {
  imported: number
  updated: number
  itemCount: number
  affectedTopics: string[]
}

/**
 * 将网页监测 / 主题搜索抓取到的条目以统一 `rss` 平台形态写入本地 `sources`，
 * 复用现有聚类、规则引擎、Webhook、报摊与溯源管线；单源隔离由调用方负责。
 */
export function ingestWatchItems(options: IngestWatchItemsOptions): IngestWatchItemsResult {
  const nowIso = (options.now ?? new Date()).toISOString()
  const database = options.dbInfo ?? runtimeDb()
  const unique: WatchIngestItem[] = []
  const seen = new Set<string>()
  for (const item of options.items) {
    const url = String(item.url ?? '').trim()
    const title = String(item.title ?? '').trim()
    if (!url || !title) continue
    if (seen.has(url)) continue
    seen.add(url)
    unique.push({
      ...item,
      title: title.slice(0, 300),
      url,
      excerpt: String(item.excerpt ?? '').trim().slice(0, 1200),
      ...(item.id ? { id: item.id } : {}),
    })
  }
  if (unique.length === 0) {
    return { imported: 0, updated: 0, itemCount: 0, affectedTopics: [] }
  }
  return savePublisherBatch(() => {
    let imported = 0
    let updated = 0
    const affected = new Set<string>()
    const candidates = options.batch ? (options.batch.current ??= loadMatchCandidates()) : loadMatchCandidates()
    const previousBoard = captureAdapterBoard(database, options.boardKey)
    database.prepare('DELETE FROM current_board WHERE platform = ?').run(options.boardKey)
    const observations: BoardObservation[] = []
    const history: ObservedSource[] = []
    for (const [idx, item] of unique.entries()) {
      const raw = {
        id: item.id ?? item.url,
        title: item.title,
        excerpt: item.excerpt ?? item.title,
        url: item.url,
        ...(item.publishedAt ? { publishedAt: item.publishedAt } : {}),
        rawPayload: {
          kind: options.boardKey.startsWith('webwatch:') ? 'web_watch' : 'search_watch',
          boardKey: options.boardKey,
          itemUrl: item.url,
        },
      }
      const source = sourceFromRawItem(
        raw,
        'rss',
        options.region,
        options.networkTier,
        options.category,
        nowIso,
      )
      // sourceFromRawItem 仅在合法声明时间时给出 source-published；否则保持 unknown
      const sourceLabel = options.sourceLabel.slice(0, 120)
      source.sourceLabel = sourceLabel
      source.sourceRank = idx + 1
      const saved = saveSource(
        source,
        raw,
        undefined,
        false,
        options.sensitivity ?? 0.24,
        candidates,
      )
      if (item.audioUrl) {
        const audio = validatePodcastAudio({
          url: item.audioUrl,
          mime: item.audioMime,
          durationSec: item.audioDurationSec,
        })
        if (audio) applySourceAudioColumns(database, saved.sourceId, audio)
      }
      database
        .prepare('INSERT OR REPLACE INTO current_board VALUES (?, ?, ?)')
        .run(options.boardKey, saved.sourceId, nowIso)
      history.push({ ...saved, source, publishedAt: item.publishedAt })
      observations.push({
        sourceId: saved.sourceId,
        rank: source.sourceRank,
        heatRaw: source.heatRaw,
        engagementScore: source.engagementScore,
      })
      if (saved.inserted) imported += 1
      else if (saved.changed) updated += 1
      if (saved.inserted || saved.changed) affected.add(saved.topicId)
    }
    recordAdapterBoardObservation(
      database,
      options.boardKey,
      observations,
      `${options.boardKey}:${nowIso}`,
      nowIso,
      previousBoard,
    )
    recordTopicObservations(database, options.boardKey, nowIso, options.networkTier, history, previousBoard)
    for (const topicId of affected) {
      updateMetrics(topicId)
      writeSnapshot(topicId, 'feed_sync')
    }
    refreshProvenanceForTopics(database, affected, nowIso)
    return {
      imported,
      updated,
      itemCount: unique.length,
      affectedTopics: Array.from(affected),
    }
  })
}
