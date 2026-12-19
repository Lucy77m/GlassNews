/**
 * Stage A3 D4 — R18 rumor-desk engine for GlassNews Mobile.
 * Deterministic Zero-AI event-level rumor state aggregation with local manual override that
 * survives recomputation. Always ships the neutral disclaimer.
 */
import { mapWithConcurrency } from '@/core/map-with-concurrency'
import {
  RUMOR_NEUTRAL_DISCLAIMER,
  classifyRumorDomain,
  classifySourceRumorSignal,
  resolveRumorTransition,
  type RumorSignalItem,
} from '@/core'
import type {
  RumorDomain,
  RumorEvidenceQuote,
  RumorListQuery,
  RumorListResult,
  RumorState,
  TopicRumorItem,
} from '@/contracts/provenance'
import type {
  MobileRepository,
  MobileRumorStateValue,
  MobileSourceRow,
  MobileTopicRumorStateRow,
} from '@/mobile/storage'

const ALL_RUMOR_DOMAINS: RumorDomain[] = ['tech-ai', 'finance-biz', 'society', 'ent-gossip', 'sports', 'general']
const ALL_RUMOR_STATES: Array<Exclude<RumorState, 'none'>> = ['unverified', 'confirmed', 'debunked', 'disputed', 'market_signal']

function toRumorState(value: MobileRumorStateValue): RumorState {
  return value
}

function quoteFromSource(source: MobileSourceRow | undefined, snippetFallback: string | null): RumorEvidenceQuote | undefined {
  if (!source) return undefined
  return {
    sourceId: source.id,
    label: source.source_label || source.platform,
    platform: source.platform,
    url: source.url,
    title: source.title,
    snippet: (snippetFallback ?? source.excerpt ?? source.title).slice(0, 200),
    observedAt: source.captured_at,
    ...(source.published_at ? { publishedAt: source.published_at } : {}),
    timeBasis:
      source.time_basis === 'published'
        ? 'source-published'
        : source.time_basis === 'source_updated'
          ? 'source-updated'
          : 'unknown',
  }
}

/**
 * Recompute `topic_rumor_state` from current sources. Preserves any user manual override
 * (`user_override_state` / note / at) and recomputes the automatic state around it.
 */
export async function recomputeMobileRumorStates(
  repo: MobileRepository,
  nowIso: string = new Date().toISOString(),
): Promise<number> {
  const [topics, links, sources] = await Promise.all([
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
  ])
  const sourceById = new Map(sources.map((s) => [s.id, s]))
  const byTopic = new Map<string, MobileSourceRow[]>()
  for (const link of links) {
    const source = sourceById.get(link.source_id)
    if (!source) continue
    const group = byTopic.get(link.topic_id)
    if (group) group.push(source)
    else byTopic.set(link.topic_id, [source])
  }

  const written = await mapWithConcurrency(topics, 4, async (topic) => {
    const topicSources = byTopic.get(topic.id) ?? []
    const items: RumorSignalItem[] = topicSources.map((s) => {
      const classified = classifySourceRumorSignal({
        id: s.id,
        url: s.url,
        platform: s.platform,
        sourceLabel: s.source_label,
        title: s.title,
        excerpt: s.excerpt,
      })
      return {
        sourceId: s.id,
        title: s.title,
        signal: classified.signal,
        rumorSnippet: classified.snippet,
        capturedAt: s.captured_at,
        publishedAt: s.published_at ?? undefined,
      }
    })
    const transition = resolveRumorTransition(items, nowIso)
    const domain = classifyRumorDomain(topic.category, topic.headline, topic.neutral_summary)
    const existing = await repo.getTopicRumorState(topic.id)
    if (!topicSources.length && !existing) return false
    const overrideState = existing?.user_override_state ?? null
    const effective = overrideState ?? transition.autoState
    await repo.upsertTopicRumorState({
      topic_id: topic.id,
      auto_state: transition.autoState,
      effective_state: effective,
      user_override_state: overrideState,
      user_override_note: existing?.user_override_note ?? '',
      user_override_at: existing?.user_override_at ?? null,
      rumor_domain: domain,
      before_source_id: transition.beforeSourceId,
      before_snippet: transition.beforeSnippet,
      after_source_id: transition.afterSourceId,
      after_snippet: transition.afterSnippet,
      transitioned_at: transition.transitionedAt,
      updated_at: nowIso,
    })
    return true
  })
  return written.filter(Boolean).length
}

/** Apply or clear a local manual rumor override for a topic (recompute preserves it). */
export async function setMobileRumorOverride(
  repo: MobileRepository,
  topicId: string,
  state: RumorState | null,
  note: string = '',
  nowIso: string = new Date().toISOString(),
): Promise<{ ok: boolean }> {
  const existing = await repo.getTopicRumorState(topicId)
  const autoState: MobileRumorStateValue = existing?.auto_state ?? 'none'
  const overrideState: MobileRumorStateValue | null = state
  const effective: MobileRumorStateValue = overrideState ?? autoState
  await repo.upsertTopicRumorState({
    topic_id: topicId,
    auto_state: autoState,
    effective_state: effective,
    user_override_state: overrideState,
    user_override_note: note.slice(0, 400),
    user_override_at: overrideState ? nowIso : null,
    rumor_domain: existing?.rumor_domain ?? 'general',
    before_source_id: existing?.before_source_id ?? null,
    before_snippet: existing?.before_snippet ?? null,
    after_source_id: existing?.after_source_id ?? null,
    after_snippet: existing?.after_snippet ?? null,
    transitioned_at: existing?.transitioned_at ?? null,
    updated_at: nowIso,
  })
  return { ok: true }
}

/** Build the rumor-desk list result with per-status / per-domain counts and honest disclaimer. */
export async function listMobileRumors(
  repo: MobileRepository,
  query: RumorListQuery = {},
): Promise<RumorListResult> {
  const nowMs = Date.now()
  const [topics, links, sources, states] = await Promise.all([
    repo.listTopics(),
    repo.listTopicSources(),
    repo.listSources(),
    repo.listTopicRumorStates(),
  ])
  const topicById = new Map(topics.map((t) => [t.id, t]))
  const sourceById = new Map(sources.map((s) => [s.id, s]))
  const linksByTopic = new Map<string, string[]>()
  for (const l of links) {
    const list = linksByTopic.get(l.topic_id) ?? []
    list.push(l.source_id)
    linksByTopic.set(l.topic_id, list)
  }

  const countsByStatus = {} as Record<Exclude<RumorState, 'none'>, number>
  for (const s of ALL_RUMOR_STATES) countsByStatus[s] = 0
  const countsByDomain = {} as Record<RumorDomain, number>
  for (const d of ALL_RUMOR_DOMAINS) countsByDomain[d] = 0

  const allItems: TopicRumorItem[] = []
  for (const state of states) {
    if (state.effective_state === 'none') continue
    const topic = topicById.get(state.topic_id)
    if (!topic) continue
    const topicSourceIds = linksByTopic.get(state.topic_id) ?? []
    const domain = (state.rumor_domain as RumorDomain) ?? 'general'
    const item: TopicRumorItem = {
      topicId: state.topic_id,
      headline: topic.headline,
      summary: topic.neutral_summary,
      category: topic.category,
      rumorDomain: domain,
      autoState: toRumorState(state.auto_state),
      effectiveState: toRumorState(state.effective_state),
      ...(state.user_override_state ? { userOverrideState: toRumorState(state.user_override_state) } : {}),
      ...(state.user_override_note ? { userOverrideNote: state.user_override_note } : {}),
      ...(state.user_override_at ? { userOverrideAt: state.user_override_at } : {}),
      independentSourceCount: topicSourceIds.length,
      totalSourceCount: topicSourceIds.length,
      reprintCollapsedCount: 0,
      ...(buildQuote(topicSourceIds, sourceById, state.before_source_id, state.before_snippet)
        ? { beforeEvidence: buildQuote(topicSourceIds, sourceById, state.before_source_id, state.before_snippet)! }
        : {}),
      ...(buildQuote(topicSourceIds, sourceById, state.after_source_id, state.after_snippet)
        ? { afterEvidence: buildQuote(topicSourceIds, sourceById, state.after_source_id, state.after_snippet)! }
        : {}),
      ...(state.transitioned_at ? { transitionedAt: state.transitioned_at } : {}),
      updatedAt: state.updated_at,
      ...(topicSourceIds[0] && sourceById.get(topicSourceIds[0])
        ? { topUrl: sourceById.get(topicSourceIds[0])!.url, topSourceLabel: sourceById.get(topicSourceIds[0])!.source_label }
        : {}),
    }
    countsByStatus[item.effectiveState as Exclude<RumorState, 'none'>] += 1
    countsByDomain[domain] += 1
    allItems.push(item)
  }

  allItems.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const filtered = allItems.filter((item) => {
    if (query.domain && query.domain !== 'all' && item.rumorDomain !== query.domain) return false
    if (query.status && query.status !== 'all' && item.effectiveState !== query.status) return false
    if (query.hours && query.hours > 0) {
      const ts = Date.parse(item.updatedAt)
      if (Number.isFinite(ts) && ts < nowMs - query.hours * 3_600_000) return false
    }
    if (query.search) {
      const needle = query.search.toLowerCase()
      if (!`${item.headline} ${item.summary}`.toLowerCase().includes(needle)) return false
    }
    return true
  })
  const limit = Math.max(1, Math.min(200, query.limit ?? 100))
  return {
    generatedAt: new Date(nowMs).toISOString(),
    disclaimer: RUMOR_NEUTRAL_DISCLAIMER,
    total: filtered.length,
    countsByStatus,
    countsByDomain,
    items: filtered.slice(0, limit),
  }
}

function buildQuote(
  topicSourceIds: string[],
  sourceById: Map<string, MobileSourceRow>,
  sourceId: string | null,
  snippet: string | null,
): RumorEvidenceQuote | undefined {
  if (!sourceId || !topicSourceIds.includes(sourceId)) return undefined
  return quoteFromSource(sourceById.get(sourceId), snippet)
}

/** Read a single topic's rumor state row (used by dossier / copilot evidence builders). */
export async function getMobileRumorState(
  repo: MobileRepository,
  topicId: string,
): Promise<MobileTopicRumorStateRow | null> {
  return repo.getTopicRumorState(topicId)
}
