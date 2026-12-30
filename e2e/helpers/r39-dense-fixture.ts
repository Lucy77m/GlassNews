import { expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { CN_ADAPTER_CATALOG } from '../../src/contracts/adapter-catalog'
import { DEFAULT_CN_RSS_PRESETS } from '../../src/contracts/rss-catalog'
import { R39_CHANNELS, R39_FAILED, R39_REPOS, r39Dataset, r39TopicId, type R39Channel, type R39Listing, type R39Topic } from './r39-dense-data'
import { resizeR30, withR30Window, type R30Fixture } from './r30-windows-fixture'

type Size = { width: number; height: number }
export type R39Options = {
  locale?: 'zh-CN' | 'ja-JP'; size?: Size; scale?: 1 | 1.25 | 1.5
  listing?: R39Listing; networkMode?: 'cn-direct' | 'global'; paperTheme?: string
  /** 替换默认样本；此时所有信源都算同步成功。README 截图用。 */
  topics?: (now: number) => R39Topic[]
}

const FAILURE = 'R39 synthetic failure: request timed out'
const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const feedId = (channel: R39Channel) => 'r39-feed-' + sha(channel.board).slice(0, 12)
/** 观测表用的榜单名：RSS 以 feed 为单位。 */
const boardOf = (channel: R39Channel) => channel.feedUrl ? 'feed:' + feedId(channel) : channel.board

function seedDense(profile: string, topics: R39Topic[], now: number, watched: readonly number[], failing = true) {
  const db = new DatabaseSync(join(profile, 'glassnews.db'))
  const at = new Date(now).toISOString()
  const synced = new Date(now - 3 * 60_000).toISOString()
  try {
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE')
    // R30 只用来安全地启动和清理窗口，它的三篇样本不进入高密度列表。
    db.exec("DELETE FROM topics WHERE id LIKE 'r30-qa-%'; DELETE FROM sources WHERE id LIKE 'r30-qa-%'; DELETE FROM observation_runs; DELETE FROM source_adapters_state")
    const topic = db.prepare(`INSERT INTO topics
      (id,headline,neutral_summary,tags_json,category,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at)
      VALUES (?,?,?,'[]',?,?,?,'',?,?)`)
    const source = db.prepare(`INSERT INTO sources
      (id,url,platform,region,detected_lang,title,excerpt,published_at,captured_at,content_hash,raw_payload,sentiment,time_basis,source_label,
       article_cached,network_tier,source_rank,category,first_seen_at,last_seen_at,consecutive_runs,best_rank,prev_rank,rank_delta)
      VALUES (?,?,?,?,?,?,?,?,?,?,'{}',?,'source-published',?,1,?,?,?,?,?,?,?,?,?)`)
    const link = db.prepare('INSERT INTO topic_sources (topic_id,source_id) VALUES (?,?)')
    const board = db.prepare("INSERT INTO current_board (platform,source_id,batch) VALUES (?,?,'r39')")
    const observation = db.prepare(`INSERT INTO topic_observations
      (topic_id,source_id,board,tier,observed_at,kind,title,url,published_at,rank,rank_delta,eligible,excerpt,time_basis)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?,'source-published')`)
    const provenance = db.prepare(`INSERT INTO source_provenance
      (source_id,shingle_sig,reprint_group_key,is_reprint,provenance_kind,rumor_signal,computed_at) VALUES (?,?,?,?,?,'none',?)`)
    const history = db.prepare(`INSERT INTO source_rank_history (id,source_id,platform,rank,engagement_score,observed_at,batch_id) VALUES (?,?,?,?,0,?,'r39')`)
    const cache = db.prepare(`INSERT INTO article_cache
      (url_hash,url,title,byline,site_name,published_at,blocks_json,plain_text,excerpt,status,content_source,error_message,fetched_at)
      VALUES (?,?,?,'R39 Fixture','Synthetic Local Archive',?,?,?,?,'ok','readability',NULL,?)`)
    const feed = db.prepare('INSERT OR REPLACE INTO feeds (id,url,title,last_synced_at,last_success_at) VALUES (?,?,?,?,?)')
    const feedSource = db.prepare('INSERT INTO feed_sources (feed_id,source_id) VALUES (?,?)')
    const adapter = db.prepare(`INSERT INTO source_adapters_state
      (adapter_id,enabled,network_tier,last_synced_at,last_success_at,last_error,consecutive_failures,item_count) VALUES (?,1,?,?,?,?,?,?)`)
    const run = db.prepare('INSERT INTO observation_runs (board,observed_at,status,tier) VALUES (?,?,?,?)')

    const counts = new Map<string, number>()
    for (const { sources } of topics) for (const { channel } of sources) counts.set(channel.board, (counts.get(channel.board) ?? 0) + 1)
    const overseas = [...new Map(topics.flatMap((item) => item.sources).filter((item) => item.channel.global)
      .map((item) => [item.channel.board, item.channel])).values()]
    for (const channel of [...R39_CHANNELS, ...overseas]) {
      const failed = failing && channel === R39_FAILED
      const tier = channel.global ? 'global' : 'cn-direct'
      if (channel.feedUrl) feed.run(feedId(channel), channel.feedUrl, channel.label, synced, synced)
      else adapter.run(channel.board, tier, synced, failed ? null : synced, failed ? FAILURE : null, failed ? 2 : 0, counts.get(channel.board) ?? 0)
      run.run(boardOf(channel), synced, failed ? 'failed' : 'success', tier)
    }
    for (const [index, item] of topics.entries()) {
      topic.run(item.id, item.headline, item.summary, item.category, item.heat, item.gap, JSON.stringify(item.sparkline), item.updated)
      const earliest = item.sources.map((entry) => entry.firstSeen).sort()[0]
      for (const [order, entry] of item.sources.entries()) {
        const { channel } = entry
        const tier = channel.global ? 'global' : 'cn-direct'
        source.run(entry.id, entry.url, channel.platform, channel.global ? 'en' : 'cn', channel.global ? 'en' : 'zh', entry.title, entry.excerpt,
          entry.published, synced, sha(entry.id), entry.sentiment, channel.label, tier, entry.rank, item.category,
          entry.firstSeen, synced, entry.runs, entry.rank, entry.rankDelta ? entry.rank + entry.rankDelta : null, entry.rankDelta || null)
        link.run(item.id, entry.id)
        board.run(channel.platform, entry.id)
        if (channel.feedUrl) feedSource.run(feedId(channel), entry.id)
        // 与应用真实写入一致：最早的来源记“发现”，后来的平台记“扩散”，名次升 5 位以上再记“飙升”。
        const kinds: Array<[string, string]> = [['sample', entry.firstSeen], [entry.firstSeen === earliest ? 'discovered' : 'platform', entry.firstSeen]]
        if (entry.rankDelta >= 5) kinds.push(['surge', synced])
        for (const [kind, seenAt] of kinds) {
          observation.run(item.id, entry.id, boardOf(channel), tier, seenAt, kind, entry.title, entry.url, entry.published, entry.rank, entry.rankDelta, entry.excerpt)
        }
        const group = entry.reprintOf ?? (item.sources.some((other) => other.reprintOf === entry.id) ? entry.id : '')
        provenance.run(entry.id, sha(entry.id).slice(0, 16), group, Number(Boolean(entry.reprintOf)),
          entry.reprintOf ? 'syndicated_reprint' : order === 0 ? 'earliest_observed' : 'unknown', at)
        if (entry.runs > 1) for (let point = 0; point < 5; point++) {
          history.run(`${entry.id}-h${point}`, entry.id, channel.platform, Math.max(1, entry.rank + (4 - point) * (1 + index % 3)),
            new Date(now - (4 - point) * 40 * 60_000 - 3 * 60_000).toISOString())
        }
        if (index < 12) {
          const blocks = Array.from({ length: 6 }, (_, part) => ({ type: 'paragraph', text: `${entry.title}。第 ${part + 1} 段为合成正文，仅供离线版面验收，不是真实报道。` }))
          cache.run(sha(entry.url).slice(0, 24), entry.url, entry.title, entry.published, JSON.stringify(blocks),
            blocks.map((block) => block.text).join('\n'), entry.excerpt, at)
        }
      }
    }

    const github = db.prepare("INSERT OR REPLACE INTO github_list_cache (key,payload,fetched_at,source) VALUES (?,?,?,'live')")
    for (const period of ['daily', 'weekly', 'monthly']) github.run(JSON.stringify(['trending', period, '']), JSON.stringify(R39_REPOS), now)
    const readme = db.prepare("INSERT OR REPLACE INTO github_readme_cache (key,payload,fetched_at,source) VALUES (?,?,?,'live')")
    const releases = db.prepare("INSERT OR REPLACE INTO github_releases_cache (key,payload,fetched_at,source) VALUES (?,'[]',?,'live')")
    for (const repo of R39_REPOS.slice(0, 5)) {
      github.run('metadata:' + repo.name, JSON.stringify(repo), now)
      releases.run(repo.name, now)
      readme.run(repo.name, JSON.stringify({ source: 'README.md', blocks: [
        { type: 'heading', level: 2, text: repo.name },
        ...Array.from({ length: 8 }, (_, part) => ({ type: 'paragraph', text: `Synthetic README paragraph ${part + 1}. ${repo.description || 'No description is provided for this invented repository.'}` })),
      ] }), now)
    }

    const row = db.prepare('SELECT payload FROM workspace_state WHERE id = 1').get() as { payload: string } | undefined
    if (!row) throw new Error('R39 fixture expects the app to have saved its workspace')
    const workspace = JSON.parse(row.payload) as Record<string, unknown>
    workspace.savedArticles = topics.slice(0, 12).map(({ id, sources: [first] }, index) => ({
      id: 'r39-saved-' + index, url: first.url, title: first.title, excerpt: first.excerpt, platform: first.channel.platform,
      sourceLabel: first.channel.label, publishedAt: first.published, savedAt: new Date(now - index * 3_600_000).toISOString(), clusterId: id,
    }))
    workspace.trackings = Object.fromEntries(watched.map((index) => [r39TopicId(index), {
      topicId: r39TopicId(index), status: 'watching', pinned: index === 0, createdAt: at,
    }]))
    db.prepare('UPDATE workspace_state SET payload = ?, updated_at = ? WHERE id = 1').run(JSON.stringify(workspace), at)
    db.exec('COMMIT')
  } finally {
    db.close()
  }
}

type Settings = Record<string, Record<string, unknown>>
type Bridge = { getSettings(): Promise<Settings>; saveSettings(settings: Settings): Promise<unknown> }

/** 保存设置并重新载入页面，等列表出现。只碰夹具自己的临时资料目录。 */
export async function applyR39Settings({ page }: R30Fixture, patch: Settings) {
  await page.evaluate(async (next) => {
    const api = (window as unknown as { glassNewsDesktop: Bridge }).glassNewsDesktop
    const current = await api.getSettings()
    const merged = Object.fromEntries(Object.entries(next).map(([key, value]) => [key, { ...current[key], ...value }]))
    await api.saveSettings({ ...current, ...merged })
  }, patch)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.locator(`[data-pulse-key-row="${r39TopicId(0)}"]`)).toBeVisible({ timeout: 20_000 })
}

/** 200 个合成专题的真实桌面窗口。沿用 R30 的一次性资料目录、断网启动与清理校验。 */
export async function withR39Window(options: R39Options, run: (fixture: R30Fixture) => Promise<void>) {
  const size = options.size ?? { width: 1440, height: 900 }
  await withR30Window({ locale: options.locale, scale: options.scale, size, frontPageDefault: 'overview' }, async (fixture) => {
    // 等首次启动的工作台落盘，否则会盖掉下面写入的收藏与关注。
    await expect.poll(() => {
      const db = new DatabaseSync(join(fixture.profile, 'glassnews.db'), { readOnly: true })
      try { return Boolean(db.prepare('SELECT 1 FROM workspace_state WHERE id = 1').get()) } finally { db.close() }
    }, { timeout: 15_000 }).toBe(true)
    const now = Date.now()
    seedDense(fixture.profile, options.topics?.(now) ?? r39Dataset(now, options.listing), now, options.listing === 'all-new' ? [] : [0, 3, 9], !options.topics)
    await applyR39Settings(fixture, {
      appearance: { paperTheme: options.paperTheme ?? 'studio-white' },
      sources: {
        networkMode: options.networkMode ?? 'cn-direct', refreshIntervalMin: 0, cnRssPresets: DEFAULT_CN_RSS_PRESETS,
        enabledAdapters: Object.fromEntries(CN_ADAPTER_CATALOG.map((item) => [item.id, item.defaultEnabled])),
      },
      navigation: { pinnedChannels: ['adapter:aibase', 'adapter:zhihu', 'adapter:cls', 'adapter:ithome', 'adapter:kr36', 'adapter:thepaper'], pinnedChannelsSeeded: true },
    })
    if (!options.scale || options.scale === 1) await resizeR30(fixture, size.width, size.height)
    await run(fixture)
  })
}
