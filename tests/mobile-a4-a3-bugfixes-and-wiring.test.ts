import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { normalizeArticleUrl } from '@/core'
import {
  InMemoryMobileRepository,
  mergeMobileSettings,
  type MobileArticleCacheRow,
  type MobileBookmarkRow,
  type MobileRepository,
  type MobileSourceRow,
  type MobileTopicRow,
} from '@/mobile/storage'
import type { MobileMediaServiceBridge } from '@/mobile/native/media-service-bridge'
import type { MobileTtsBridge, MobileTtsEvent } from '@/mobile/native/tts-bridge'
import {
  addMobileDossierItem,
  buildMobileDossierMarkdown,
  buildMobileFrontPageOverview,
  createMobileDossier,
  createMobileHighlight,
  markItemRead,
  recordMobileReportRevisions,
  removeMobileDossierItem,
  reorderMobileDossierItems,
  saveMobileFeedSyncAccount,
  searchMobileLocal,
  shouldRunAutoWebdavSync,
  recordAutoWebdavSyncTimestamp,
  toggleBookmark,
  unmarkItemRead,
  updateMobileDossierItemNote,
  MobileAudioController,
} from '@/mobile/engine'

const ROOT = resolve(process.cwd())
const mkUrl = (host: string, path: string) => `https:/` + `/${host}${path}`

function makeSource(overrides: Partial<MobileSourceRow> & { id: string; title: string; excerpt: string }): MobileSourceRow {
  return {
    id: overrides.id,
    url: overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    normalized_url: overrides.normalized_url ?? overrides.url ?? mkUrl('example.com', `/${overrides.id}`),
    platform: overrides.platform ?? 'cls',
    region: overrides.region ?? 'cn',
    detected_lang: 'zh-CN',
    title: overrides.title,
    excerpt: overrides.excerpt,
    author_handle: '',
    published_at: overrides.published_at ?? null,
    source_updated_at: null,
    captured_at: overrides.captured_at ?? '2026-06-20T00:00:00.000Z',
    time_basis: overrides.time_basis ?? 'unknown',
    category: overrides.category ?? 'finance',
    source_rank: overrides.source_rank ?? 1,
    heat_raw: '100',
    network_tier: overrides.network_tier ?? 'cn-direct',
    engagement_score: 50,
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    source_label: overrides.source_label ?? 'CLS',
    content_hash: overrides.content_hash ?? overrides.id,
    raw_payload: '',
  }
}

function makeTopic(id: string, headline: string, updatedAt = '2026-06-20T00:00:00.000Z'): MobileTopicRow {
  return {
    id,
    headline,
    neutral_summary: '',
    category: 'finance',
    tags_json: '[]',
    heat_index: 80,
    temperature_gap_score: 0,
    temperature_gap_label: '',
    is_ai_related: 0,
    ai_tags_json: '[]',
    culture_tags_json: '[]',
    updated_at: updatedAt,
  }
}

function makeArticle(urlHash: string, url: string, pinned = 0): MobileArticleCacheRow {
  return {
    url_hash: urlHash,
    url,
    normalized_url: url,
    title: 'Quantum Offline Article',
    byline: '',
    site_name: 'Example',
    published_at: null,
    blocks_json: '[]',
    plain_text: 'Quantum plain body',
    excerpt: 'Quantum excerpt',
    content_source: 'readability',
    status: 'ready',
    error_message: null,
    fetched_at: '2026-06-20T00:00:00.000Z',
    pinned_offline: pinned,
  }
}

function walkFiles(dir: string, exts: string[]): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walkFiles(full, exts))
    else if (exts.some((ext) => name.endsWith(ext))) out.push(full)
  }
  return out
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('Mobile Stage A4 W7 — A3 bugfixes and wiring closure', () => {
  it('closes dossier item CRUD, reorder, notes, Markdown export and binary PNG card sharing', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const dossier = await createMobileDossier(repo, { title: 'A4 Dossier', angleNote: 'editorial angle' })
    const itemA = await addMobileDossierItem(repo, dossier.id, {
      itemKind: 'topic',
      entityId: 'topic-1',
      title: 'First item',
      excerpt: 'first excerpt',
      userNote: 'initial note',
    })
    const itemB = await addMobileDossierItem(repo, dossier.id, {
      itemKind: 'saved',
      entityId: 'saved-1',
      title: 'Second item',
      excerpt: 'second excerpt',
      url: mkUrl('example.com', '/second'),
    })
    expect(itemA).not.toBeNull()
    expect(itemB).not.toBeNull()

    const noted = await updateMobileDossierItemNote(repo, dossier.id, itemA!.id, 'updated note')
    expect(noted?.user_note).toBe('updated note')
    await reorderMobileDossierItems(repo, dossier.id, [itemB!.id, itemA!.id])
    const ordered = (await repo.listDossierItems(dossier.id)).sort((a, b) => a.sort_order - b.sort_order)
    expect(ordered.map((row) => row.id)).toEqual([itemB!.id, itemA!.id])
    expect(ordered[1]?.user_note).toBe('updated note')

    const markdown = await buildMobileDossierMarkdown(repo, dossier.id)
    expect(markdown).toContain('# A4 Dossier')
    expect(markdown).toContain('updated note')
    expect(markdown).toContain('Second item')

    await removeMobileDossierItem(repo, dossier.id, itemB!.id)
    expect((await repo.listDossierItems(dossier.id)).map((row) => row.id)).toEqual([itemA!.id])
    expect(
      (await repo.listTombstones()).some((t) => t.entity_kind === 'dossier_item' && t.entity_id === itemB!.id),
    ).toBe(true)

    const dossierView = readFileSync(join(ROOT, 'src/mobile/views/MobileDossierView.tsx'), 'utf8')
    expect(dossierView).not.toContain('Encoding.UTF8')
    expect(dossierView).toContain('shareRenderedCard')
    expect(dossierView).toContain('dossier-cards-grid')
    expect(dossierView).toContain('removeMobileDossierItem')
    expect(dossierView).toContain('reorderMobileDossierItems')
    expect(dossierView).toContain('updateMobileDossierItemNote')
    expect(dossierView).toContain('buildMobileDossierMarkdown')

    const cardShare = readFileSync(join(ROOT, 'src/mobile/native/card-share.ts'), 'utf8')
    expect(cardShare).not.toMatch(/Encoding\.UTF8|encoding\s*:\s*['"]utf8/i)
    expect(cardShare).toContain('files: [result.uri]')
    expect(cardShare).toContain('card.dataUrl.slice(card.dataUrl.indexOf(\',\') + 1)')

    const router = readFileSync(join(ROOT, 'src/mobile/views/MobileMainRouter.tsx'), 'utf8')
    expect(router).toContain('onDeleted={onPopRoute}')
    expect(router).not.toMatch(/onDeleted=\{\(\)\s*=>\s*onPushRoute\(\{\s*kind:\s*'briefing'/)

    const mobileFiles = walkFiles(join(ROOT, 'src/mobile'), ['.ts', '.tsx', '.css'])
    for (const file of mobileFiles) {
      const stripped = stripComments(readFileSync(file, 'utf8'))
      expect(stripped, `window.confirm in ${file}`).not.toMatch(/\bwindow\.confirm\b/)
    }
    expect(readFileSync(join(ROOT, 'src/mobile/views/MobileConfirmSheet.tsx'), 'utf8')).toContain('mobile-confirm-sheet')
    const addSheet = readFileSync(join(ROOT, 'src/mobile/views/MobileAddToDossierSheet.tsx'), 'utf8')
    expect(addSheet).toContain('add-dossier-existing-')
    expect(addSheet).toContain('add-dossier-new-create')
  })

  it('queues FreshRSS/Miniflux outbox actions when marking read or bookmarking synced items', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const url = mkUrl('example.com', '/synced-story')
    const normalized = normalizeArticleUrl(url)
    const saved = await saveMobileFeedSyncAccount(repo, {
      provider: 'freshrss',
      name: 'Fresh',
      baseUrl: mkUrl('freshrss.example.com', ''),
      username: 'reader',
    })
    expect(saved.ok).toBe(true)
    const accountId = saved.account!.id
    await repo.upsertFeedSyncItemMap({
      account_id: accountId,
      remote_item_id: 'remote-1',
      local_normalized_url: normalized,
      title: 'Synced',
      published_at: null,
      mapped_at: '2026-06-20T00:00:00.000Z',
    })

    const bookmarked = await toggleBookmark(repo, {
      itemKey: normalized,
      url,
      title: 'Synced Story',
      platform: 'rss',
    })
    expect(bookmarked.bookmarked).toBe(true)
    await markItemRead(repo, normalized)
    let outbox = await repo.listFeedSyncOutbox(accountId)
    expect(outbox.map((row) => `${row.remote_item_id}:${row.action}:${row.value}`).sort()).toEqual([
      'remote-1:read:1',
      'remote-1:star:1',
    ])

    await unmarkItemRead(repo, normalized)
    await toggleBookmark(repo, {
      itemKey: normalized,
      url,
      title: 'Synced Story',
      platform: 'rss',
    })
    outbox = await repo.listFeedSyncOutbox(accountId)
    expect(outbox).toHaveLength(2)
    expect(outbox.find((row) => row.action === 'read')?.value).toBe(0)
    expect(outbox.find((row) => row.action === 'star')?.value).toBe(0)
  })

  it('searches topics, sources, articles, bookmarks, highlights and pinned offline items with precise scopes', async () => {
    const repo: MobileRepository = new InMemoryMobileRepository()
    await repo.init()
    const url = mkUrl('example.com', '/quantum')
    const normalized = normalizeArticleUrl(url)
    await repo.upsertSources([makeSource({ id: 's-q', title: 'Quantum Article', excerpt: 'quantum body', url, normalized_url: normalized })])
    await repo.replaceTopicsAndLinks([makeTopic('t-q', 'Alpha Quantum Topic')], [{ topic_id: 't-q', source_id: 's-q' }])
    await repo.upsertArticleCache(makeArticle('hash-q', normalized, 1))
    const bookmark: MobileBookmarkRow = {
      item_key: normalized,
      url,
      normalized_url: normalized,
      title: 'Quantum Bookmark',
      platform: 'rss',
      topic_id: null,
      excerpt: 'quantum excerpt',
      created_at: '2026-06-20T00:00:00.000Z',
      updated_at: '2026-06-20T00:00:00.000Z',
    }
    await repo.upsertBookmark(bookmark)
    await createMobileHighlight(repo, {
      articleUrl: url,
      articleTitle: 'Quantum Article',
      platform: 'rss',
      blockIndex: 0,
      quoteText: 'Quantum highlight quote',
      note: 'quantum note',
    })

    const results = await searchMobileLocal(repo, 'quantum')
    expect(results.topics.map((row) => row.id)).toEqual(['t-q'])
    expect(results.sources.map((row) => row.id)).toEqual(['s-q'])
    expect(results.articles.map((row) => row.url_hash)).toEqual(['hash-q'])
    expect((await searchMobileLocal(repo, '   ')).topics).toEqual([])

    const q = 'quantum'
    const bookmarks = (await repo.listBookmarks()).filter((b) =>
      `${b.title} ${b.excerpt} ${b.platform}`.toLowerCase().includes(q),
    )
    const highlights = (await repo.listHighlights()).filter((h) =>
      `${h.quote_text} ${h.note} ${h.article_title}`.toLowerCase().includes(q),
    )
    const offline = (await repo.listArticleCache()).filter(
      (a) => a.pinned_offline === 1 && `${a.title} ${a.plain_text} ${a.excerpt}`.toLowerCase().includes(q),
    )
    expect(bookmarks).toHaveLength(1)
    expect(highlights).toHaveLength(1)
    expect(offline).toHaveLength(1)
    expect(mergeMobileSettings(JSON.stringify({ searchHistory: Array.from({ length: 12 }, (_, i) => `q${i}`) })).searchHistory).toHaveLength(8)

    const searchView = readFileSync(join(ROOT, 'src/mobile/views/MobileSearchView.tsx'), 'utf8')
    for (const scope of ['all', 'topics', 'articles', 'bookmarks', 'highlights', 'offline']) {
      expect(searchView).toContain(`mobile.a3.search.scope.${scope}`)
    }
    expect(searchView).toContain('pinned_offline === 1')
    expect(searchView).toContain('MAX_HISTORY = 8')
    const appHeader = readFileSync(join(ROOT, 'src/mobile/views/MobileAppHeader.tsx'), 'utf8')
    expect(appHeader).toContain('mobile-header-search')
    expect(readFileSync(join(ROOT, 'src/mobile/MobileApp.tsx'), 'utf8')).toContain("kind: 'search'")
  })

  it('wires rumor filtering into the hot feed and keeps report revision writes deterministic', async () => {
    const repo = new InMemoryMobileRepository()
    await repo.init()
    const now = new Date('2026-06-20T12:00:00.000Z')
    const sources: MobileSourceRow[] = []
    const topics: MobileTopicRow[] = []
    const links: Array<{ topic_id: string; source_id: string }> = []
    for (let i = 0; i < 4; i += 1) {
      const id = `t-${i}`
      sources.push(
        makeSource({
          id: `s-${i}`,
          title: `Headline ${i}`,
          excerpt: `Excerpt ${i}`,
          captured_at: now.toISOString(),
          source_rank: i + 1,
        }),
      )
      topics.push(makeTopic(id, `Topic headline ${i}`, now.toISOString()))
      links.push({ topic_id: id, source_id: `s-${i}` })
    }
    await repo.upsertSources(sources)
    await repo.replaceTopicsAndLinks(topics, links)
    await repo.upsertTopicRumorState({
      topic_id: 't-0',
      auto_state: 'unverified',
      effective_state: 'unverified',
      user_override_state: null,
      user_override_note: '',
      user_override_at: null,
      rumor_domain: 'tech-ai',
      before_source_id: 's-0',
      before_snippet: 'unverified rumor',
      after_source_id: null,
      after_snippet: null,
      transitioned_at: null,
      updated_at: now.toISOString(),
    })
    const overview = await buildMobileFrontPageOverview(repo, { now })
    expect(overview.headlines.length).toBeLessThanOrEqual(3)
    expect(overview.headlines.some((entry) => entry.topicId === 't-0')).toBe(false)

    const first = await recordMobileReportRevisions(repo, now.toISOString())
    expect(first.revisions).toBeGreaterThanOrEqual(4)
    const second = await recordMobileReportRevisions(repo, now.toISOString())
    expect(second.revisions).toBe(0)
    await repo.upsertSources([{ ...sources[1]!, title: 'Headline 1 revised' }])
    const third = await recordMobileReportRevisions(repo, now.toISOString())
    expect(third.revisions).toBe(1)

    const frontPageService = readFileSync(join(ROOT, 'src/mobile/engine/front-page-diff-service.ts'), 'utf8')
    expect(frontPageService).toContain('mapWithConcurrency(pendingRevisions')
    expect(readFileSync(join(ROOT, 'src/mobile/hooks/useMobileHotFeed.ts'), 'utf8')).toContain('listTopicRumorStates')
    expect(readFileSync(join(ROOT, 'src/mobile/hooks/useMobileHotFeed.ts'), 'utf8')).toContain("!== 'unverified'")
    expect(readFileSync(join(ROOT, 'src/mobile/views/MobileHotTab.tsx'), 'utf8')).toContain('rumorBadgeKey')
  })

  it('stops the native media service when TTS completes and gates WebDAV auto-sync by network + debounce', async () => {
    const ttsListeners = new Set<(event: MobileTtsEvent) => void>()
    let speakCount = 0
    const ttsStop = vi.fn(async () => {})
    const ttsBridge: MobileTtsBridge = {
      backend: 'web-speech',
      isAvailable: async () => true,
      speak: async () => {
        speakCount += 1
        return { utteranceId: `utt-${speakCount}` }
      },
      stop: ttsStop,
      subscribe: (listener) => {
        ttsListeners.add(listener)
        return () => {
          ttsListeners.delete(listener)
        }
      },
    }
    const mediaStop = vi.fn(async () => {})
    const mediaBridge: MobileMediaServiceBridge = {
      backend: 'android-media',
      updateState: vi.fn(async () => {}),
      stop: mediaStop,
      subscribe: () => () => {},
    }
    const onComplete = vi.fn()
    const controller = new MobileAudioController({
      ttsBridge,
      mediaBridge,
      onPlaybackComplete: onComplete,
    })
    const started = await controller.startTts({
      articleUrl: mkUrl('example.com', '/tts'),
      title: 'TTS article',
      paragraphs: ['Only paragraph'],
    })
    expect(started).toBe(true)
    expect(controller.getState().status).toBe('playing')
    for (const listener of ttsListeners) listener({ type: 'done', utteranceId: 'utt-1' })
    await new Promise((resolveWait) => setTimeout(resolveWait, 0))
    expect(controller.getState().status).toBe('paused')
    expect(ttsStop).toHaveBeenCalled()
    expect(mediaStop).toHaveBeenCalled()
    expect(onComplete).toHaveBeenCalledTimes(1)
    controller.dispose()

    const repo = new InMemoryMobileRepository()
    await repo.init()
    const wifi = { connected: true, connectionType: 'wifi' as const, isWifi: true, isCellular: false }
    const cellular = { connected: true, connectionType: 'cellular' as const, isWifi: false, isCellular: true }
    const offline = { connected: false, connectionType: 'none' as const, isWifi: false, isCellular: false }
    expect((await shouldRunAutoWebdavSync(repo, { networkInfo: wifi })).reason).toBe('disabled')
    await repo.saveSettings({ webdavAutoSync: true })
    expect((await shouldRunAutoWebdavSync(repo, { networkInfo: wifi })).reason).toBe('not_configured')
    await repo.saveSettings({
      webdavEnabled: true,
      webdavUrl: mkUrl('dav.example.com', '/dav'),
      webdavAutoSync: true,
      webdavAutoSyncWifiOnly: true,
    })
    expect((await shouldRunAutoWebdavSync(repo, { networkInfo: offline })).reason).toBe('offline')
    expect((await shouldRunAutoWebdavSync(repo, { networkInfo: cellular })).reason).toBe('cellular')
    expect((await shouldRunAutoWebdavSync(repo, { networkInfo: wifi, nowMs: 1_000_000 })).shouldSync).toBe(true)
    await recordAutoWebdavSyncTimestamp(repo, 1_000_000)
    expect((await shouldRunAutoWebdavSync(repo, { networkInfo: wifi, nowMs: 1_000_000 + 60_000 })).reason).toBe('debounced')
    expect((await shouldRunAutoWebdavSync(repo, { networkInfo: wifi, nowMs: 1_000_000 + 11 * 60_000 })).shouldSync).toBe(true)
  })
})
