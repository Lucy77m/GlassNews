/**
 * Stage A4 — Front-page widget snapshot builder (R17 Top 3 headlines + updated time).
 * Pushes a compact non-secret JSON snapshot to the zero-permission Android AppWidgetProvider.
 */
import type { MobileRepository } from '@/mobile/storage'
import {
  createMobileWidgetBridge,
  type MobileWidgetBridge,
  type MobileWidgetSnapshot,
} from '@/mobile/native/widget-bridge'
import { buildMobileFrontPageOverview } from './front-page-diff-service'

export type { MobileWidgetSnapshot, MobileWidgetStory } from '@/mobile/native/widget-bridge'

function cleanHeadline(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 120)
}

export async function buildMobileWidgetSnapshot(
  repo: MobileRepository,
  options: { now?: Date } = {},
): Promise<MobileWidgetSnapshot> {
  const now = options.now ?? new Date()
  const [overview, topics, links] = await Promise.all([
    buildMobileFrontPageOverview(repo, { now }),
    repo.listTopics(),
    repo.listTopicSources(),
  ])
  const topicById = new Map(topics.map((t) => [t.id, t]))
  const linkCountByTopic = new Map<string, number>()
  for (const link of links) {
    linkCountByTopic.set(link.topic_id, (linkCountByTopic.get(link.topic_id) ?? 0) + 1)
  }
  const stories = overview.headlines.slice(0, 3).map((headline) => {
    const topic = topicById.get(headline.topicId)
    const heat = Number(topic?.heat_index)
    return {
      topicId: headline.topicId,
      headline: cleanHeadline(headline.headline),
      category: headline.category,
      heatIndex: Number.isFinite(heat) ? heat : 0,
      sourceCount: linkCountByTopic.get(headline.topicId) ?? 0,
    }
  })
  return { generatedAt: now.toISOString(), stories }
}

export async function refreshMobileWidgetSnapshot(
  repo: MobileRepository,
  options: { now?: Date; bridge?: MobileWidgetBridge } = {},
): Promise<{ ok: boolean; snapshot: MobileWidgetSnapshot; pushed: boolean }> {
  const snapshot = await buildMobileWidgetSnapshot(repo, { now: options.now })
  const bridge = options.bridge ?? createMobileWidgetBridge()
  const pushed = await bridge.updateSnapshot(snapshot).catch(() => false)
  return { ok: true, snapshot, pushed }
}
