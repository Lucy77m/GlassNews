import type { DatabaseSync } from 'node:sqlite'
import type { Platform, SourceItem } from '../../src/contracts/glassnews'
import { detectCultureSubtags } from '../../src/lib/culture-subtags'
import { categoryToDomainTheme, computeClusterHeat, inferTopicCategory } from './clustering'
import { getAdapterById } from './sources/desktop-registry'
import type { SourceCategory } from './sources/types'

function host(url: unknown) {
  try { return new URL(String(url)).hostname.replace(/^www\./, '') } catch { return '' }
}

// Called inside the schema transaction. Legacy feed entries have no feed foreign key.
export function reclassifyV7(db: DatabaseSync) {
  if (db.prepare("SELECT 1 FROM schema_meta WHERE key='v7_reclassified'").get()) return
  const feeds = db.prepare('SELECT url,title FROM feeds WHERE title IS NOT NULL').all()
  const feedByTitle = new Map(feeds.map((f) => [String(f.title), f]))
  const ranks = new Map<string, number>()
  const update = db.prepare('UPDATE sources SET source_label=?,source_rank=?,category=?,culture_tags_json=? WHERE id=?')
  for (const row of db.prepare('SELECT id,title,excerpt,url,platform,category,author_handle,source_rank,source_label FROM sources ORDER BY published_at DESC, rowid').all()) {
    const adapter = getAdapterById(row.platform as Platform)
    let label = adapter?.label ?? String(row.source_label || '')
    let rank = row.source_rank
    if (row.platform === 'rss') {
      const domain = host(row.url)
      const matches = feeds.filter(f => domain && host(f.url) === domain)
      const feed = feedByTitle.get(String(row.author_handle ?? '')) ?? (matches.length === 1 ? matches[0] : undefined)
      label ||= String(feed?.title || domain || 'RSS')
      const position = (ranks.get(label) ?? 0) + 1
      ranks.set(label, position)
      rank ??= position
    }
    const text = String(row.title) + ' ' + row.excerpt
    const category = inferTopicCategory(text, adapter?.defaultCategory ?? (row.category || 'hot') as SourceCategory)
    update.run(label || null, rank ?? null, category, JSON.stringify(detectCultureSubtags(text, label)), row.id)
  }
  const linked = db.prepare('SELECT s.* FROM topic_sources t JOIN sources s ON t.source_id=s.id WHERE t.topic_id=? ORDER BY s.published_at DESC')
  const save = db.prepare('UPDATE topics SET category=?,domain_theme=?,culture_tags_json=?,heat_index=?,tags_json=? WHERE id=?')
  for (const topic of db.prepare('SELECT id, headline, neutral_summary, category, tags_json, domain_theme FROM topics').all()) {
    const rows = linked.all(topic.id)
    const sources = rows.map(r => ({
      platform: r.platform, sourceLabel: r.source_label, sourceRank: r.source_rank,
      publishedAt: r.published_at, engagementScore: r.engagement_score,
    } as SourceItem))
    const text = rows.map(r => r.title + ' ' + r.excerpt).join(' ') || topic.headline + ' ' + topic.neutral_summary
    const category = inferTopicCategory(text, (rows[0]?.category || 'hot') as SourceCategory)
    const tags = new Set(rows.flatMap(r => JSON.parse(String(r.culture_tags_json)) as string[]))
    const theme = categoryToDomainTheme(category)
    const previous = JSON.parse(String(topic.tags_json)) as string[]
    const retained = previous.filter(tag => tag !== topic.category && tag !== topic.domain_theme)
    save.run(category, theme ?? null, JSON.stringify([...tags]), computeClusterHeat(sources),
      JSON.stringify([...new Set([category, ...(theme ? [theme] : []), ...retained])]), topic.id)
  }
  db.prepare("INSERT INTO schema_meta(key,value) VALUES ('v7_reclassified','1')").run()
}
