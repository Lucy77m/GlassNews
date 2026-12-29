import { readModuleSource } from './module-source'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: {
    getPath: () => join(tmpdir(), 'glassnews-r23-w2-test'),
  },
}))

import { migrateDatabase } from '../electron/backend/database'
import {
  parseSearchOperators,
  resolveOperatorCutoff,
  serializeSearchQuery,
  sinceRangeToHours,
} from '../electron/backend/search-operators'
import {
  getSearchIndexStats,
  querySearchIndex,
  rebuildSearchIndex,
} from '../electron/backend/search-index'
import {
  listSavedSearches,
  removeSavedSearch,
  saveSavedSearch,
  setSavedSearchPinned,
} from '../electron/backend/saved-searches'
import { SOURCE_DIRECTORY } from '../src/contracts/desktop-source-directory'
import { SETTINGS_SECTIONS } from '../src/settings/schema'
import {
  SETTINGS_SEARCH_ENTRIES,
  searchSettings,
} from '../src/components/settings/settings-search-index'
import { zhCN } from '../src/i18n/locales/zh-CN'

const ROOT = resolve(__dirname, '..')
const NOW = new Date('2026-12-18T12:00:00.000Z')
const isoAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000).toISOString()

function createDb(now = NOW): DatabaseSync {
  const db = new DatabaseSync(':memory:')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (v) => String(v).toLowerCase())
  migrateDatabase(db)

  const recent = isoAgo(2)
  const old = isoAgo(24 * 10)

  db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
  ).run('t-recent', '推理模型开源新架构', '多机构评测推理模型与芯片效率', 'ai', '["AI","推理模型"]', 95, 12, '均衡', '[1,2]', recent, 'ai')
  db.prepare(
    `INSERT INTO topics (id, headline, neutral_summary, domain_theme, tags_json, heat_index, temperature_gap_score, temperature_gap_label, sparkline_json, has_debate, has_swarm, updated_at, category)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`,
  ).run('t-old', '旧闻归档条目', '十天前的历史议题', 'tech', '["旧闻"]', 40, 5, '均衡', '[1]', old, 'tech')

  const insertSource = db.prepare(
    `INSERT INTO sources (id, url, platform, region, detected_lang, title, excerpt, author_handle, published_at, captured_at, engagement_score, sentiment, content_hash, raw_payload, source_label)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  insertSource.run('s-1', 'https://news.ycombinator.com/item?id=1', 'hn', 'global', 'en', 'DeepSeek Reasoning Benchmark', 'Benchmark for open weights reasoning model', null, recent, recent, 88, 'neutral', 'hash-s-1', '{}', 'Hacker News')
  insertSource.run('s-2', 'https://example.com/article-1', 'rss', 'global', 'en', 'Community Reactions To Reasoning Model', 'Readers debate the reasoning model release', null, recent, recent, 45, 'neutral', 'hash-s-2', '{}', 'Example Feed')

  db.prepare(
    `INSERT INTO topic_dossiers (id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at)
     VALUES (?, ?, ?, 'wechat', 'inbox', ?, ?, ?, ?)`,
  ).run('d-1', 'DeepSeek 推理模型 选题单', '对比开源与闭源路线', '["AI","推理"]', '草稿正文：推理模型成本拐点', recent, recent)

  db.prepare(
    `INSERT INTO topic_rumor_state (topic_id, rumor_domain, auto_state, updated_at) VALUES (?, ?, ?, ?)`,
  ).run('t-recent', 'ai', 'pending', recent)

  db.prepare(
    `INSERT INTO weekly_reviews (id, week_key, range_start, range_end, generated_at, payload_json, topic_ids_json)
     VALUES (?, ?, ?, ?, ?, ?, '[]')`,
  ).run('w-1', '2026-W51', '2026-12-14', '2026-12-20', recent, JSON.stringify({ lead: '本周推理模型与芯片要闻', topTopics: [{ headline: '推理模型开源新架构' }] }))

  db.prepare(
    `INSERT INTO external_comment_cache (cache_key, scope_kind, target_id, payload_json, comment_count, fetched_at, expires_at)
     VALUES (?, 'article', ?, ?, 1, ?, ?)`,
  ).run('c-1', 'https://example.com/article-1', JSON.stringify({ title: '网友热议推理模型', comments: [{ author: 'u1', body: '这个推理模型很强' }] }), recent, old)

  db.prepare(
    `INSERT INTO local_imported_docs (id, doc_url, file_name, format, title, blocks_json, plain_text, byte_size, created_at, updated_at)
     VALUES (?, ?, ?, 'md', ?, '[]', ?, 120, ?, ?)`,
  ).run('doc-1', 'local-doc://doc-1', 'note.md', '本地精读笔记', '关于推理模型与芯片的本地摘录', recent, recent)

  db.prepare(`INSERT INTO read_items (item_key, kind, read_at) VALUES (?, 'topic', ?)`).run('topic:t-old', recent)
  return db
}

describe('R23 W2 · settings cross-section search index', () => {
  it('covers all five settings sections with searchable entries', () => {
    const sections = new Set(SETTINGS_SEARCH_ENTRIES.map((entry) => entry.section))
    expect(SETTINGS_SECTIONS).toHaveLength(5)
    for (const section of SETTINGS_SECTIONS) {
      expect(sections.has(section.id)).toBe(true)
    }
    expect(SETTINGS_SEARCH_ENTRIES.length).toBeGreaterThanOrEqual(35)
    for (const entry of SETTINGS_SEARCH_ENTRIES) {
      expect(entry.aliases.trim().length).toBeGreaterThan(0)
      // Anchors kept their old names when eight pages became five; the live test in r29 checks where each one is mounted.
      expect(entry.anchor).toMatch(/^(appearance|reading|sources|byok|automation|agent|shortcuts|diagnostics)-/)
    }
  })

  it('matches zh / en / ja / ko synonyms and title keywords', () => {
    const resolveZh = (key: keyof typeof zhCN) => zhCN[key]
    for (const query of ['备份', 'backup', 'バックアップ', '백업']) {
      expect(searchSettings(query, resolveZh).some((e) => e.id === 'diagnostics-fullbackup')).toBe(true)
    }
    expect(searchSettings('自动备份', resolveZh)).toEqual([]) // No scheduler control in desktop settings.
    expect(searchSettings('栏宽', resolveZh)[0]?.anchor).toBe('appearance-typography')
    expect(searchSettings('SMTP').some((e) => e.id === 'automation-smtp')).toBe(true)
    expect(searchSettings('思源').some((e) => e.id === 'reading-vault-export')).toBe(true)
    expect(searchSettings('TTS').some((e) => e.id === 'reading-tts')).toBe(true)
    expect(searchSettings('源包').some((e) => e.id === 'sources-packs')).toBe(true)
    expect(searchSettings('deep link', resolveZh).some((e) => e.id === 'diagnostics-protocol')).toBe(true)
    expect(searchSettings('   ')).toEqual([])
    expect(searchSettings('zzzz-no-such-setting')).toEqual([])
  })

  it('requires every token to match (AND) and returns anchor entries for sources', () => {
    const resolveZh = (key: keyof typeof zhCN) => zhCN[key]
    const results = searchSettings('sources 源包')
    expect(results.some((e) => e.id === 'sources-packs')).toBe(true)
    expect(results.every((e) => e.section === 'sources')).toBe(true)
    const health = searchSettings('信源体检', resolveZh)
    expect(health[0]?.id).toBe('sources-health')
    expect(health[0]?.anchor).toBe('sources-health')
  })
})

describe('R23 W2 · deterministic search operators', () => {
  it('parses documented operators and leaves plain keywords', () => {
    const parsed = parseSearchOperators(
      'AI 模型 platform:hn domain:https://Example.com/ tag:推理 unread:true since:7d has:comment entity:DeepSeek',
    )
    expect(parsed.tokens).toEqual(['AI', '模型'])
    expect(parsed.text).toBe('AI 模型')
    expect(parsed.operatorCount).toBe(7)
    expect(parsed.operators).toEqual({
      platform: 'hn',
      domain: 'example.com',
      tag: '推理',
      unread: true,
      since: '7d',
      has: 'comment',
      entity: 'DeepSeek',
    })
  })

  it('ignores invalid operator values and keeps unknown prefixes as keywords', () => {
    const parsed = parseSearchOperators('foo:bar platform:bad!value value! unread:false since:1y has:like')
    expect(parsed.operators).toEqual({})
    expect(parsed.operatorCount).toBe(0)
    expect(parsed.tokens).toEqual(['foo:bar', 'value!'])
  })

  it('round-trips serialization without losing operators', () => {
    const operators = parseSearchOperators('模型 platform:rss tag:AI since:24h entity:芯片').operators
    const serialized = serializeSearchQuery('模型 推理', operators)
    const reparsed = parseSearchOperators(serialized)
    expect(reparsed.operators).toEqual(operators)
    expect(reparsed.tokens).toEqual(['模型', '推理'])
  })

  it('picks the stricter cutoff between explicit timeRange and since:', () => {
    expect(resolveOperatorCutoff('all', undefined, NOW)).toBeNull()
    expect(sinceRangeToHours('24h')).toBe(24)
    expect(sinceRangeToHours('30d')).toBe(720)
    const strict = resolveOperatorCutoff('7d', '24h', NOW)
    expect(strict).toBe(new Date(NOW.getTime() - 24 * 3_600_000).toISOString())
    const looser = resolveOperatorCutoff('24h', '30d', NOW)
    expect(looser).toBe(new Date(NOW.getTime() - 24 * 3_600_000).toISOString())
    const week = resolveOperatorCutoff('all', '7d', NOW)
    expect(week).toBe(new Date(NOW.getTime() - 7 * 24 * 3_600_000).toISOString())
  })
})

describe('R23 W2 · extended index kinds and operator filters', () => {
  it('indexes dossier / rumor / weekly_review / directory / comment / local_doc kinds', () => {
    const db = createDb()
    const stats = rebuildSearchIndex(db, { now: NOW })
    expect(stats.byKind.dossier).toBe(1)
    expect(stats.byKind.rumor).toBe(1)
    expect(stats.byKind.weekly_review).toBe(1)
    expect(stats.byKind.directory).toBe(SOURCE_DIRECTORY.length)
    expect(stats.byKind.comment).toBe(1)
    expect(stats.byKind.local_doc).toBe(1)
    expect(getSearchIndexStats(db).totalDocs).toBe(stats.totalDocs)
    db.close()
  })

  it('retrieves new kinds by keyword and respects scope filters', () => {
    const db = createDb()
    rebuildSearchIndex(db, { now: NOW })

    const dossier = querySearchIndex({ query: '选题单' }, db, NOW)
    expect(dossier.hits.some((hit) => hit.kind === 'dossier' && hit.entityId === 'd-1')).toBe(true)
    expect(dossier.hits.some((hit) => hit.kind === 'topic')).toBe(false)

    const scoped = querySearchIndex({ query: '选题单', scope: 'topics' }, db, NOW)
    expect(scoped.hits.every((hit) => hit.kind === 'topic')).toBe(true)

    const localDoc = querySearchIndex({ query: '本地摘录' }, db, NOW)
    expect(localDoc.hits.some((hit) => hit.kind === 'local_doc' && hit.entityId === 'doc-1')).toBe(true)

    const weekly = querySearchIndex({ query: '本周' }, db, NOW)
    expect(weekly.hits.some((hit) => hit.kind === 'weekly_review')).toBe(true)
    db.close()
  })

  it('applies platform / domain / tag / entity filters deterministically', () => {
    const db = createDb()
    rebuildSearchIndex(db, { now: NOW })

    const byPlatform = querySearchIndex({ query: 'platform:hn' }, db, NOW)
    expect(byPlatform.hits.length).toBe(1)
    expect(byPlatform.hits[0]).toMatchObject({ kind: 'source', entityId: 's-1', platform: 'hn' })

    const byDomain = querySearchIndex({ query: 'domain:news.ycombinator.com' }, db, NOW)
    expect(byDomain.hits.some((hit) => hit.entityId === 's-1')).toBe(true)
    expect(byDomain.hits.every((hit) => (hit.url ?? '').includes('news.ycombinator.com'))).toBe(true)

    const byTag = querySearchIndex({ query: 'tag:推理' }, db, NOW)
    expect(byTag.hits.some((hit) => hit.kind === 'dossier')).toBe(true)
    expect(byTag.hits.every((hit) => hit.kind !== 'source')).toBe(true)

    const byEntity = querySearchIndex({ query: 'entity:deepseek' }, db, NOW)
    expect(byEntity.hits.some((hit) => hit.kind === 'dossier')).toBe(true)
    expect(byEntity.hits.every((hit) => hit.kind !== 'topic')).toBe(true)

    const combined = querySearchIndex({ query: 'reasoning platform:hn' }, db, NOW)
    expect(combined.hits.length).toBe(1)
    expect(combined.hits[0]?.entityId).toBe('s-1')
    db.close()
  })

  it('applies unread:true / since:24h / has:comment filters', () => {
    const db = createDb()
    rebuildSearchIndex(db, { now: NOW })

    const unread = querySearchIndex({ query: 'unread:true' }, db, NOW)
    expect(unread.hits.some((hit) => hit.entityId === 't-recent')).toBe(true)
    expect(unread.hits.some((hit) => hit.entityId === 't-old')).toBe(false)

    const recent = querySearchIndex({ query: 'since:24h' }, db, NOW)
    expect(recent.hits.some((hit) => hit.entityId === 't-recent')).toBe(true)
    expect(recent.hits.some((hit) => hit.entityId === 't-old')).toBe(false)

    const withComments = querySearchIndex({ query: 'has:comment' }, db, NOW)
    expect(withComments.hits.some((hit) => hit.kind === 'comment')).toBe(true)
    expect(withComments.hits.some((hit) => hit.entityId === 's-2')).toBe(true)
    expect(withComments.hits.some((hit) => hit.entityId === 's-1')).toBe(false)
    db.close()
  })
})

describe('R23 W2 · saved_searches CRUD', () => {
  it('creates, lists, pins, updates and removes saved searches', () => {
    const db = createDb()
    const first = saveSavedSearch(
      { name: '  推理追踪  ', query: ' 推理模型 platform:hn ', scope: 'articles', filters: { timeRange: '7d' } },
      db,
      '2026-12-18T10:00:00.000Z',
    )
    expect(first.ok).toBe(true)
    expect(first.item).toMatchObject({
      name: '推理追踪',
      query: '推理模型 platform:hn',
      scope: 'articles',
      filters: { timeRange: '7d' },
      pinned: false,
      createdAt: '2026-12-18T10:00:00.000Z',
    })
    expect(first.item!.id.startsWith('saved-')).toBe(true)

    const second = saveSavedSearch(
      { name: '日报', query: 'since:24h', scope: 'all', filters: { timeRange: '24h' } },
      db,
      '2026-12-18T11:00:00.000Z',
    )
    expect(second.ok).toBe(true)
    expect(listSavedSearches(db).map((item) => item.name)).toEqual(['日报', '推理追踪'])

    expect(setSavedSearchPinned(first.item!.id, true, db, '2026-12-18T11:30:00.000Z').ok).toBe(true)
    expect(listSavedSearches(db).map((item) => item.name)).toEqual(['推理追踪', '日报'])
    expect(listSavedSearches(db)[0]?.pinned).toBe(true)

    const updated = saveSavedSearch(
      { id: first.item!.id, name: '推理追踪 v2', query: '推理模型', scope: 'all', filters: { timeRange: '24h' } },
      db,
      '2026-12-18T12:00:00.000Z',
    )
    expect(updated.ok).toBe(true)
    expect(updated.item).toMatchObject({
      id: first.item!.id,
      name: '推理追踪 v2',
      createdAt: '2026-12-18T10:00:00.000Z',
      updatedAt: '2026-12-18T12:00:00.000Z',
      pinned: true,
    })

    expect(removeSavedSearch(second.item!.id, db)).toEqual({ ok: true })
    expect(removeSavedSearch(second.item!.id, db)).toEqual({ ok: false })
    expect(listSavedSearches(db)).toHaveLength(1)
    db.close()
  })

  it('rejects empty name/query, falls back invalid scope and bounds oversized filters', () => {
    const db = createDb()
    expect(saveSavedSearch({ name: '  ', query: 'AI' }, db).ok).toBe(false)
    expect(saveSavedSearch({ name: '空检索', query: '  ' }, db).ok).toBe(false)
    const huge = saveSavedSearch(
      {
        name: '大过滤器',
        query: 'AI',
        scope: 'unknown' as never,
        filters: { blob: 'x'.repeat(9_000), timeRange: '7d' },
      },
      db,
      NOW.toISOString(),
    )
    expect(huge.ok).toBe(true)
    expect(huge.item?.scope).toBe('all')
    expect(huge.item?.filters).toEqual({})
    db.close()
  })
})

describe('R23 W2 · wiring guards', () => {
  const read = (relative: string) => readFileSync(resolve(ROOT, relative), 'utf8')

  it('exposes saved searches through the R23 preload bridge and IPC channels', () => {
    const preload = read('electron/preload.ts')
    const ipc = readModuleSource('electron/ipc/r23-experience-ipc.ts')
    for (const channel of [
      'r23:saved-searches-list',
      'r23:saved-searches-save',
      'r23:saved-searches-remove',
      'r23:saved-searches-pin',
    ]) {
      expect(ipc).toContain(channel)
    }
    expect(preload).toContain('r23:saved-searches-list')
    expect(preload).toContain('savedSearches')
  })

  it('keeps the palette, quick setup strip and help shortcuts wired', () => {
    const palette = read('src/components/modals/PaletteSavedSearches.tsx')
    const quickSetup = read('src/components/pulse/QuickSetupStrip.tsx')
    const welcomeHost = read('src/app/App.tsx')
    const shortcuts = read('src/app/hooks/useGlobalShortcuts.ts')
    const shortcutKeys = read('src/core/reader-shortcuts-pure.ts')
    const help = read('src/components/modals/HelpGlossaryModal.tsx')

    expect(palette).toContain('r23.palette.savedSearches')
    expect(read('src/components/modals/PaletteInput.tsx')).toContain('r23.palette.operatorHint')
    expect(read('src/components/modals/PaletteResultsList.tsx')).toContain('r23.palette.operatorHint')
    expect(quickSetup).toContain('confirmSwitchToGlobal')
    expect(quickSetup).toContain('onboardingDismissed')
    expect(quickSetup).not.toContain('data-glass-host')
    expect(welcomeHost).toContain('quickSetup={<QuickSetupStrip')
    expect(shortcutKeys).toContain("if (key === '?') return 'help'")
    expect(shortcuts).toContain('resolveReaderShortcut(event)')
    expect(shortcuts).toContain("inInput && (shortcut === 'help' || isReaderShortcutView(shortcut))")
    expect(help).toContain("t('r23.help.shortcutGroups')")
    expect(help).toContain('g g')
    expect(help).toContain('Shift + G')
    expect(help).toContain('?')
  })
})
