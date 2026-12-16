import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export interface R14Fixture {
  dir: string
  dbPath: string
  cleanup(): void
}

export function createR14Fixture(settingsOverride?: Record<string, unknown>): R14Fixture {
  const dir = mkdtempSync(join(tmpdir(), 'glassnews-r14-'))
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE schema_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE topics (
      id TEXT PRIMARY KEY, headline TEXT NOT NULL, neutral_summary TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'hot', domain_theme TEXT,
      heat_index REAL NOT NULL, temperature_gap_score REAL NOT NULL DEFAULT 0,
      temperature_gap_label TEXT NOT NULL DEFAULT '', sparkline_json TEXT NOT NULL DEFAULT '[]',
      has_debate INTEGER NOT NULL DEFAULT 0, has_swarm INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
    );
    CREATE TABLE sources (
      id TEXT PRIMARY KEY, url TEXT NOT NULL, platform TEXT NOT NULL, region TEXT NOT NULL,
      detected_lang TEXT, title TEXT NOT NULL, excerpt TEXT NOT NULL, author_handle TEXT,
      published_at TEXT NOT NULL, captured_at TEXT NOT NULL, engagement_score REAL NOT NULL DEFAULT 0,
      sentiment TEXT NOT NULL DEFAULT 'neutral', content_hash TEXT NOT NULL UNIQUE, raw_payload TEXT NOT NULL DEFAULT '{}',
      source_label TEXT
    );
    CREATE TABLE topic_sources (topic_id TEXT NOT NULL, source_id TEXT NOT NULL, PRIMARY KEY (topic_id, source_id));
    CREATE TABLE article_cache (
      url_hash TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL, byline TEXT, site_name TEXT,
      published_at TEXT, blocks_json TEXT NOT NULL DEFAULT '[]', plain_text TEXT NOT NULL, excerpt TEXT,
      status TEXT NOT NULL DEFAULT 'ok', error_message TEXT, fetched_at TEXT NOT NULL
    );
    CREATE TABLE search_index_docs (
      doc_id TEXT PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL, title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '', translation_text TEXT NOT NULL DEFAULT '',
      platform TEXT, source_label TEXT, url TEXT, published_at TEXT, updated_at TEXT NOT NULL
    );
    CREATE TABLE daily_briefings (
      id TEXT PRIMARY KEY, date_key TEXT NOT NULL UNIQUE, generated_at TEXT NOT NULL, since_at TEXT,
      payload_json TEXT NOT NULL, ai_lead TEXT
    );
    CREATE TABLE article_highlights (
      id TEXT PRIMARY KEY, article_url TEXT NOT NULL, normalized_url TEXT NOT NULL, article_title TEXT NOT NULL,
      platform TEXT NOT NULL DEFAULT '', source_label TEXT, block_index INTEGER NOT NULL DEFAULT 0,
      start_offset INTEGER NOT NULL DEFAULT 0, end_offset INTEGER NOT NULL DEFAULT 0, quote_text TEXT NOT NULL,
      prefix_text TEXT NOT NULL DEFAULT '', suffix_text TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'amber',
      note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE workspace_state (id INTEGER PRIMARY KEY, payload TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE source_adapters_state (
      adapter_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, network_tier TEXT,
      last_synced_at TEXT, last_error TEXT, consecutive_failures INTEGER NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0, last_latency_ms INTEGER, avg_latency_ms INTEGER,
      last_http_status INTEGER, error_kind TEXT, cooldown_until TEXT, last_success_at TEXT
    );
    CREATE TABLE feeds (
      id TEXT PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT, enabled INTEGER NOT NULL DEFAULT 1,
      last_synced_at TEXT, last_error TEXT, consecutive_failures INTEGER NOT NULL DEFAULT 0,
      item_count INTEGER NOT NULL DEFAULT 0, last_latency_ms INTEGER, avg_latency_ms INTEGER,
      last_http_status INTEGER, error_kind TEXT, cooldown_until TEXT, last_success_at TEXT
    );
    CREATE TABLE github_list_cache (key TEXT PRIMARY KEY, payload TEXT NOT NULL, fetched_at INTEGER NOT NULL, source TEXT NOT NULL);
    INSERT INTO schema_meta(key, value) VALUES ('version', '13');
  `)
  db.prepare('INSERT INTO topics VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'topic-1', 'AI 监管新规落地', '多国同步讨论平台责任与开源模型边界。', 'ai', 'governance', 86.5, 0.32, '中等温差', '[]', 1, 0, '2026-12-16T08:00:00.000Z',
  )
  db.prepare('INSERT INTO topics VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'topic-2', '全球芯片供应回暖', '多家厂商上调季度指引。', 'finance', 'finance', 64.2, 0.12, '低温差', '[]', 0, 0, '2026-12-16T06:00:00.000Z',
  )
  db.prepare('INSERT INTO sources (id,url,platform,region,detected_lang,title,excerpt,author_handle,published_at,captured_at,engagement_score,sentiment,content_hash,raw_payload,source_label) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'src-a1', 'https://example.org/news/ai-rules', 'cls', 'cn', 'zh', 'AI 监管新规落地：平台责任边界明确',
    '监管部门发布新规，要求平台披露算法推荐逻辑。', '财联社', '2026-12-16T07:30:00.000Z', '2026-12-16T07:31:00.000Z', 88, 'neutral', 'hash-a1', '{}', '财联社',
  )
  db.prepare('INSERT INTO sources (id,url,platform,region,detected_lang,title,excerpt,author_handle,published_at,captured_at,engagement_score,sentiment,content_hash,raw_payload,source_label) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'src-a2', 'https://example.com/ai/eu-rules', 'rss', 'en', 'en', 'EU lawmakers debate open-source AI rules',
    'European lawmakers debated exemptions for open-source AI models.', 'Example News', '2026-12-16T07:10:00.000Z', '2026-12-16T07:12:00.000Z', 72, 'positive', 'hash-a2', '{}', 'Example News',
  )
  db.prepare('INSERT INTO topic_sources VALUES (?,?)').run('topic-1', 'src-a1')
  db.prepare('INSERT INTO topic_sources VALUES (?,?)').run('topic-1', 'src-a2')
  db.prepare('INSERT INTO article_cache (url_hash,url,title,byline,site_name,published_at,blocks_json,plain_text,excerpt,status,fetched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(
    'abc123', 'https://example.com/ai/eu-rules', 'EU lawmakers debate open-source AI rules', 'Jane Doe', 'Example News',
    '2026-12-16T07:10:00.000Z', '[]',
    'European lawmakers debated exemptions for open-source AI models on Tuesday. The draft text keeps transparency duties while protecting independent researchers.',
    'European lawmakers debated exemptions.', 'ok', '2026-12-16T07:15:00.000Z',
  )
  db.prepare('INSERT INTO search_index_docs (doc_id,kind,entity_id,title,body,tags,platform,source_label,url,published_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(
    'topic:topic-1', 'topic', 'topic-1', 'AI 监管新规落地',
    '多国同步讨论平台责任与开源模型边界。', 'ai', '', '', null, '2026-12-16T08:00:00.000Z', '2026-12-16T08:00:00.000Z',
  )
  db.prepare('INSERT INTO search_index_docs (doc_id,kind,entity_id,title,body,tags,platform,source_label,url,published_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(
    'url:abc123', 'article', 'https://example.com/ai/eu-rules', 'EU lawmakers debate open-source AI rules',
    'European lawmakers debated exemptions for open-source AI models.', '', 'rss', 'Example News',
    'https://example.com/ai/eu-rules', '2026-12-16T07:10:00.000Z', '2026-12-16T07:15:00.000Z',
  )
  db.prepare('INSERT INTO daily_briefings VALUES (?,?,?,?,?,?)').run(
    'brief-1', '2026-12-16', '2026-12-16T08:30:00.000Z', '2026-12-15T08:30:00.000Z',
    JSON.stringify({ topics: [{ id: 'topic-1', headline: 'AI 监管新规落地', heatIndex: 86.5 }] }), '今日主线：AI 监管与开源边界。',
  )
  db.prepare('INSERT INTO article_highlights VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'hl-1', 'https://example.com/ai/eu-rules', 'https://example.com/ai/eu-rules', 'EU lawmakers debate open-source AI rules',
    'rss', 'Example News', 0, 0, 42, 'European lawmakers debated exemptions', '', '', 'amber',
    '关键转折句', '2026-12-16T09:00:00.000Z', '2026-12-16T09:00:00.000Z',
  )
  db.prepare('INSERT INTO workspace_state VALUES (1, ?, ?)').run(
    JSON.stringify({
      version: 1,
      updatedAt: '2026-12-16T08:00:00.000Z',
      topicTracking: [
        { topicId: 'topic-1', status: 'watching', pinned: true, createdAt: '2026-12-16T08:00:00.000Z' },
        { topicId: 'topic-2', status: 'untracked', pinned: false, createdAt: '2026-12-16T08:00:00.000Z' },
      ],
      savedArticles: [{ id: 'saved-1', url: 'https://example.com/ai/eu-rules', title: 'EU lawmakers debate open-source AI rules', platform: 'rss', sourceLabel: 'Example News', savedAt: '2026-12-16T09:05:00.000Z', tags: ['ai'], note: '稍后精读' }],
    }),
    '2026-12-16T09:05:00.000Z',
  )
  db.prepare('INSERT INTO source_adapters_state (adapter_id, enabled, network_tier, last_synced_at, last_error, consecutive_failures, item_count, last_latency_ms, avg_latency_ms, last_http_status, error_kind, last_success_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'cls', 1, 'cn-direct', '2026-12-16T08:05:00.000Z', null, 0, 30, 240, 260, 200, 'ok', '2026-12-16T08:05:00.000Z',
  )
  db.prepare('INSERT INTO feeds (id,url,title,enabled,last_synced_at,last_error,consecutive_failures,item_count,last_latency_ms,avg_latency_ms,last_http_status,error_kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'feed-1', 'https://example.com/rss', 'Example RSS', 1, '2026-12-16T08:10:00.000Z', null, 0, 20, 320, 300, 200, 'ok',
  )
  db.prepare('INSERT INTO github_list_cache VALUES (?,?,?,?)').run(
    'trending:daily:all', JSON.stringify([
      { fullName: 'obra/superpowers', url: 'https://github.com/obra/superpowers', description: 'Agent skills', language: 'TypeScript', starsToday: 420 },
      { fullName: 'rust-lang/rust', url: 'https://github.com/rust-lang/rust', description: 'Rust', language: 'Rust', starsToday: 120 },
    ]), Date.parse('2026-12-16T07:00:00.000Z'), 'cache',
  )
  db.close()

  const baseSettings: Record<string, unknown> = {
    version: 1,
    agentApi: { enabled: false, port: 18421, allowWrites: false, allowAiExecution: false },
    sources: { networkMode: 'cn-direct', sourceProxyModes: {}, mutedKeywords: ['剧透'], boostKeywords: ['AI'], customProxyUrl: 'http://127.0.0.1:7890' },
    navigation: { customTopics: [{ id: 'ct1', label: '我的 AI 专题', keywords: ['AI'], scope: 'all' }] },
    byok: {
      providers: [{ id: 'p-secret', name: 'Provider', kind: 'openai-compatible', baseUrl: 'https://api.example.test/v1', enabled: true, apiKey: 'sk-super-secret-value-123456', models: ['m1'] }],
      slots: { translateModel: { providerId: 'p-secret', model: 'm1' } },
    },
  }
  const merge = (base: Record<string, unknown>, override?: Record<string, unknown>): Record<string, unknown> => {
    if (!override) return base
    const out: Record<string, unknown> = { ...base }
    for (const [key, value] of Object.entries(override)) {
      if (value && typeof value === 'object' && !Array.isArray(value) && out[key] && typeof out[key] === 'object' && !Array.isArray(out[key])) {
        out[key] = { ...(out[key] as Record<string, unknown>), ...(value as Record<string, unknown>) }
      } else {
        out[key] = value
      }
    }
    return out
  }
  writeFileSync(join(dir, 'settings.json'), JSON.stringify(merge(baseSettings, settingsOverride), null, 2))

  return {
    dir,
    dbPath,
    cleanup() {
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
