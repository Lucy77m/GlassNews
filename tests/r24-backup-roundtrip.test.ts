import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

const electronStub = vi.hoisted(() => ({ root: '', choices: [] as number[] }))
vi.mock('electron', () => ({
  app: {
    getPath: () => electronStub.root,
    getVersion: () => '0.1.1',
    getLocale: () => 'zh-CN',
  },
  dialog: {
    showMessageBoxSync: vi.fn(() => electronStub.choices.shift() ?? 0),
    showErrorBox: vi.fn(),
    showOpenDialogSync: vi.fn(() => undefined),
  },
  safeStorage: { isEncryptionAvailable: () => false },
}))

import { closeDatabase, migrateDatabase } from '../electron/backend/database'
import {
  buildFullWorkspaceBackup,
  exportFullWorkspaceBackupToFile,
  restoreFullWorkspaceBackupFromFile,
  restoreFullWorkspaceBackupPayload,
  validateBackupPayload,
  type GlassNewsBackupV4,
} from '../electron/backup-service'
import { createAutoBackupRunner } from '../electron/auto-backup-service'
import { listSnapshots } from '../electron/db-snapshot'
import { prepareDatabase } from '../electron/stability/recovery'
import { syncLocalFolderSync } from '../electron/backend/local-sync-engine'

const NOW = '2026-12-18T12:00:00.000Z'
const cleanupDirs: string[] = []

function openFixture(prefix: string): { dir: string; dbPath: string; db: DatabaseSync } {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  cleanupDirs.push(dir)
  electronStub.root = dir
  electronStub.choices = []
  const dbPath = join(dir, 'glassnews.db')
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000')
  db.function('gn_casefold', { deterministic: true, directOnly: true }, (value) => String(value).toLowerCase())
  migrateDatabase(db)
  return { dir, dbPath, db }
}

function seedCompleteWorkspace(db: DatabaseSync): void {
  db.prepare('INSERT INTO workspace_state(id,payload,updated_at) VALUES(1,?,?)').run(JSON.stringify({
    version: 1,
    savedArticles: [],
    trackings: { 'topic-1': { topicId: 'topic-1', status: 'watching', pinned: true } },
  }), NOW)
  db.prepare("INSERT INTO feeds(id,url,title,enabled,last_synced_at) VALUES('feed-1','https://news.example.com/rss.xml','Example',1,?)").run(NOW)
  const insertTopic = db.prepare(`INSERT INTO topics(
    id,headline,neutral_summary,domain_theme,tags_json,heat_index,temperature_gap_score,
    temperature_gap_label,sparkline_json,has_debate,has_swarm,updated_at,category
  ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
  insertTopic.run('topic-1', 'Shared event', 'Verified summary', 'tech', '["ai"]', 90, 12, 'balanced', '[1,2]', 1, 1, NOW, 'tech')
  insertTopic.run('topic-2', 'Curated event', 'Second summary', 'tech', '[]', 50, 0, 'balanced', '[]', 0, 0, NOW, 'tech')
  db.prepare(`INSERT INTO sources(
    id,url,platform,region,detected_lang,title,excerpt,author_handle,published_at,captured_at,
    engagement_score,sentiment,content_hash,raw_payload,category,source_label,
    audio_url,audio_mime,audio_duration_sec,external_item_id,comment_rss_url
  ) VALUES('source-1','https://news.example.com/story','rss','global','en','Story','Evidence','newsroom',?, ?,100,'neutral','hash-source-1','{}','tech','Example','https://cdn.example.com/episode.mp3','audio/mpeg',300,'external-1','https://news.example.com/comments.xml')`).run(NOW, NOW)
  db.prepare("INSERT INTO topic_sources(topic_id,source_id) VALUES('topic-1','source-1'),('topic-2','source-1')").run()
  db.prepare("INSERT INTO feed_sources(feed_id,source_id) VALUES('feed-1','source-1')").run()
  db.prepare(`INSERT INTO topic_snapshots(
    id,topic_id,trigger,created_at,heat_index,temperature_gap_score,cn_sentiment_avg,
    en_sentiment_avg,source_ids_json,dominant_narrative
  ) VALUES('snapshot-1','topic-1','manual',?,90,12,0,0,'["source-1"]','baseline')`).run(NOW)
  db.prepare(`INSERT INTO topic_changes(
    id,topic_id,from_snapshot_id,to_snapshot_id,kind,summary,before_value,after_value,
    magnitude,direction,source_ids_json,evidence_quality,created_at
  ) VALUES('change-1','topic-1','snapshot-1','snapshot-1','heat','Heat changed','1','2',1,'up','["source-1"]','high',?)`).run(NOW)
  db.prepare("INSERT INTO topic_identity_map(legacy_id,topic_id,status) VALUES('legacy-1','topic-2','merged')").run()
  db.prepare(`INSERT INTO debate_runs(
    id,topic_id,provider_id,provider_kind,model,status,started_at,completed_at,duration_ms,output_json
  ) VALUES('debate-1','topic-1','local','ollama','test-model','completed',?,?,10,'{"summary":"ok"}')`).run(NOW, NOW)
  db.prepare("INSERT INTO github_tracked_repos(key,repo_json,tags_json,note,release_ids_json,unread_json) VALUES('example/repo','{\"name\":\"repo\"}','[\"ai\"]','watch','[]','[]')").run()
  db.prepare("INSERT INTO github_repo_snapshots(id,repo_key,captured_at,stars) VALUES(1,'example/repo',?,42)").run(NOW)
  db.prepare("INSERT INTO read_items(item_key,kind,read_at) VALUES('topic:topic-1','topic',?)").run(NOW)
  db.prepare(`INSERT INTO article_highlights(
    id,article_url,normalized_url,article_title,platform,source_label,block_index,start_offset,
    end_offset,quote_text,prefix_text,suffix_text,color,note,category,created_at,updated_at
  ) VALUES('highlight-1','https://news.example.com/story','https://news.example.com/story','Story','rss','Example',0,0,5,'quote','','','amber','note','fact',?,?)`).run(NOW, NOW)
  db.prepare("INSERT INTO reading_progress(normalized_url,article_url,scroll_ratio,block_index,scroll_top,updated_at) VALUES('https://news.example.com/story','https://news.example.com/story',0.5,1,120,?)").run(NOW)
  db.prepare("INSERT INTO daily_briefings(id,date_key,generated_at,since_at,payload_json,ai_lead) VALUES('brief-1','2026-12-18',?,?,'{\"topTopics\":[]}',NULL)").run(NOW, NOW)
  db.prepare(`INSERT INTO swarm_runs(
    id,topic_id,provider_id,provider_kind,model,status,depth,shock_hour,token_budget,
    tokens_used,usage_estimated,started_at,completed_at,payload_json
  ) VALUES('swarm-1','topic-1','local','ollama','test-model','completed','standard',1,100,10,1,?,?,'{"ok":true}')`).run(NOW, NOW)
  db.prepare(`INSERT INTO swarm_interviews(
    id,run_id,cohort_id,cluster_id,question,answer,cited_source_ids_json,step_hour,model,created_at,
    tokens_used,usage_estimated,token_budget
  ) VALUES('interview-1','swarm-1','cohort-1','topic-1','Q','A','["source-1"]',1,'test-model',?,10,1,100)`).run(NOW)
  db.prepare("INSERT INTO topic_dossiers(id,title,angle_note,target_platform,status,tags_json,draft_markdown,created_at,updated_at) VALUES('dossier-1','Dossier','Angle','wechat','inbox','[]','Draft',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO dossier_items(id,dossier_id,item_kind,entity_id,title,url,excerpt,user_note,sort_order,added_at) VALUES('dossier-item-1','dossier-1','topic','topic-2','Item','https://news.example.com/story','Excerpt','Note',0,?)").run(NOW)
  db.prepare("INSERT INTO dossier_drafts(id,dossier_id,mode,target_platform,provider_id,provider_kind,model,status,token_budget,tokens_used,usage_estimated,payload_json,started_at,completed_at) VALUES('draft-1','dossier-1','ai_outline','wechat','local','ollama','test-model','completed',100,10,1,'{}',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO web_watch_sources(id,name,page_url,item_selector,title_selector,link_selector,created_at,updated_at) VALUES('watch-1','Watch','https://watch.example.com','.item','.title','a',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO search_watch_feeds(id,name,query,custom_template_url,created_at,updated_at) VALUES('search-1','Search','ai','https://search.example.com/rss?q={query}',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO copilot_sessions(id,title,scope_kind,scope_entity_id,created_at,updated_at) VALUES('copilot-1','Copilot','topic','topic-1',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO copilot_messages(id,session_id,role,mode,content,citations_json,status,created_at) VALUES('message-1','copilot-1','assistant','local_evidence','Answer','[\"source-1\"]','completed',?)").run(NOW)
  db.prepare("INSERT INTO feed_groups(id,name,sort_order,created_at,updated_at) VALUES('group-1','Group',0,?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO feed_group_members(group_id,feed_url,feed_title,created_at) VALUES('group-1','https://news.example.com/rss.xml','Example',?)").run(NOW)
  db.prepare("INSERT INTO feed_sync_accounts(id,provider,name,base_url,username,enabled,created_at,updated_at) VALUES('account-1','freshrss','Account','https://sync.example.com','reader',0,?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO audio_playback_state(audio_url,kind,position_sec,duration_sec,rate,updated_at) VALUES('https://cdn.example.com/episode.mp3','podcast',30,300,1.25,?)").run(NOW)
  db.prepare("INSERT INTO weekly_reviews(id,week_key,range_start,range_end,generated_at,payload_json,topic_ids_json) VALUES('week-1','2026-W51','2026-12-14','2026-12-20',?,'{}','[\"topic-1\"]')").run(NOW)
  db.prepare("INSERT INTO local_sync_tombstones(entity_kind,entity_id,deleted_at,device_id) VALUES('highlight','deleted-highlight',?,'device-a')").run(NOW)
  db.prepare("INSERT INTO local_sync_runs(id,mode,status,started_at,completed_at,stats_json) VALUES('sync-run-1','folder','completed',?,?,'{}')").run(NOW, NOW)
  db.prepare("INSERT INTO saved_searches(id,name,query,scope,filters_json,pinned,created_at,updated_at) VALUES('saved-1','Saved','entity:Example','all','{}',1,?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO topic_curation_overrides(id,kind,source_id,from_topic_id,to_topic_id,reason,active,created_at,payload_json) VALUES('override-1','merge','source-1','topic-1','topic-2','manual',1,?,'{\"sourceIds\":[]}')").run(NOW)
  db.prepare("INSERT INTO local_imported_docs(id,doc_url,file_name,format,title,blocks_json,plain_text,byte_size,created_at,updated_at) VALUES('doc-1','local-doc://doc-1','note.md','md','Local note','[{\"type\":\"paragraph\",\"text\":\"text\"}]','text',4,?,?)").run(NOW, NOW)

  db.prepare("INSERT INTO reading_history(normalized_url,url,title,first_read_at,last_read_at) VALUES('https://private.example/history','https://private.example/history','history-marker',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO external_comment_cache(cache_key,scope_kind,target_id,payload_json,fetched_at,expires_at) VALUES('comment-marker','article','story','{}',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO text_embeddings_cache(text_hash,model,vector_json,created_at,last_used_at) VALUES('embedding-marker','local','[]',?,?)").run(NOW, NOW)
  db.prepare("INSERT INTO stability_events(id,kind,severity,detail_json,created_at) VALUES('stability-marker','renderer-gone','warn','{}',?)").run(NOW)
  db.prepare("INSERT INTO health_snapshots(id,taken_at,db_bytes,wal_bytes,row_counts_json) VALUES('health-marker',?,1,0,'{}')").run(NOW)
  db.prepare("INSERT INTO article_cache(url_hash,url,title,blocks_json,plain_text,status,fetched_at,offline_pinned) VALUES('offline-marker','https://private.example/offline','Offline','[]','offline-body-marker','ok',?,1)").run(NOW)
}

function writeSensitiveSettings(dir: string): void {
  writeFileSync(join(dir, 'credentials.enc'), 'credentials-vault-marker', 'utf8')
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({
    version: 1,
    appearance: { paperTheme: 'studio-white' },
    ai: { apiKey: 'sk-r24-invalid-placeholder-123456' },
    githubPat: 'ghp_r24invalidplaceholder1234567890',
    cookie: 'cookie-marker',
    automation: { webhooks: [{ id: 'webhook-1', url: 'https://hooks.slack.com/services/T00000000/B00000000/webhook-secret-marker', hasSecretConfigured: true }] },
    vault: { siyuan: { token: 'siyuan-secret-marker', hasTokenConfigured: true } },
    reading: { tts: { apiKey: 'tts-secret-marker', hasCloudKeyConfigured: true } },
    sources: { searchProviders: { custom: { apiKey: 'search-secret-marker' } } },
    briefing: { smtp: { password: 'smtp-secret-marker', hasPasswordConfigured: true } },
    sync: { hasPassphraseConfigured: true, webdav: { password: 'sync-secret-marker', hasSecretConfigured: true } },
  }), 'utf8')
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]))
  }
  return value
}

function rowsHash(rows: unknown): string {
  const normalized = (Array.isArray(rows) ? rows : [rows]).map(canonical)
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
}

function backupTableHashes(backup: GlassNewsBackupV4): Record<string, string> {
  const data = backup.data
  const rows: Record<string, unknown> = {
    settings: data.settings,
    workspace_state: data.workspace,
    feeds: data.feeds,
    debate_runs: data.debateRuns,
    github_tracked_repos: data.githubTrackedRepos,
    github_repo_snapshots: data.githubRepoSnapshots,
    read_items: data.readItems,
    article_highlights: data.articleHighlights,
    reading_progress: data.readingProgress,
    daily_briefings: data.dailyBriefings,
    swarm_runs: data.swarmRuns,
    swarm_interviews: data.swarmInterviews,
  }
  const addBlock = (block: Record<string, unknown> | undefined, names: Record<string, string>) => {
    if (!block) return
    for (const [key, table] of Object.entries(names)) rows[table] = block[key]
  }
  addBlock(data.evidence as unknown as Record<string, unknown>, Object.fromEntries([
    'topics', 'sources', 'topic_sources', 'topic_snapshots', 'topic_changes', 'topic_identity_map', 'feed_sources',
  ].map((name) => [name, name])))
  addBlock(data.dossiers as unknown as Record<string, unknown>, {
    topicDossiers: 'topic_dossiers', dossierItems: 'dossier_items', dossierDrafts: 'dossier_drafts',
  })
  addBlock(data.r20 as unknown as Record<string, unknown>, {
    webWatchSources: 'web_watch_sources', searchWatchFeeds: 'search_watch_feeds',
    copilotSessions: 'copilot_sessions', copilotMessages: 'copilot_messages',
  })
  addBlock(data.r21 as unknown as Record<string, unknown>, {
    feedGroups: 'feed_groups', feedGroupMembers: 'feed_group_members', feedSyncAccounts: 'feed_sync_accounts',
    audioPlaybackState: 'audio_playback_state', weeklyReviews: 'weekly_reviews',
    localSyncTombstones: 'local_sync_tombstones', localSyncRuns: 'local_sync_runs',
  })
  addBlock(data.r23 as unknown as Record<string, unknown>, {
    savedSearches: 'saved_searches', topicCurationOverrides: 'topic_curation_overrides', localImportedDocs: 'local_imported_docs',
  })
  return Object.fromEntries(Object.entries(rows).map(([table, value]) => [table, rowsHash(value)]))
}

function legacyVersion(full: GlassNewsBackupV4, version: 1 | 2 | 3 | 4): unknown {
  const raw = structuredClone(full) as unknown as { schemaVersion: number; manifest?: unknown; data: Record<string, unknown> }
  raw.schemaVersion = version
  if (version < 4) {
    delete raw.manifest
    for (const key of ['evidence', 'dossiers', 'r20', 'r21', 'r23']) delete raw.data[key]
  }
  if (version < 3) {
    delete raw.data.swarmRuns
    delete raw.data.swarmInterviews
  }
  if (version < 2) {
    delete raw.data.articleHighlights
    delete raw.data.readingProgress
    delete raw.data.dailyBriefings
  }
  return raw
}

function count(db: DatabaseSync, table: string): number {
  return Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0)
}

function dropTable(db: DatabaseSync, table: string): void {
  const triggers = db.prepare("SELECT name,tbl_name,sql FROM sqlite_master WHERE type='trigger'").all() as Array<{ name: string; tbl_name: string; sql: string }>
  for (const trigger of triggers) {
    if (trigger.tbl_name !== table && new RegExp(`\\b${table}\\b`).test(trigger.sql)) {
      db.exec(`DROP TRIGGER IF EXISTS "${trigger.name}"`)
    }
  }
  db.exec(`DROP TABLE IF EXISTS ${table}`)
}

function dropColumn(db: DatabaseSync, table: string, column: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((row) => String(row.name))
  if (columns.includes(column)) db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`)
}

function downgradeShape(db: DatabaseSync, version: number): void {
  const additions: Array<[number, string[]]> = [
    [23, ['stability_events', 'health_snapshots']],
    [22, ['reading_history', 'saved_searches', 'topic_curation_overrides', 'local_imported_docs']],
    [21, ['external_comment_cache']],
    [20, ['feed_groups', 'feed_group_members', 'feed_sync_accounts', 'feed_sync_item_map', 'feed_sync_outbox', 'audio_playback_state', 'weekly_reviews', 'local_sync_tombstones', 'local_sync_runs', 'text_embeddings_cache']],
    [19, ['web_watch_sources', 'search_watch_feeds', 'copilot_sessions', 'copilot_messages']],
    [18, ['topic_dossiers', 'dossier_items', 'dossier_drafts']],
    [17, ['source_provenance', 'topic_rumor_state']],
    [16, ['report_revisions', 'report_revision_stats']],
    [15, ['observation_runs', 'topic_observations', 'progress_receipts', 'evidence_exclusions', 'trend_daily_cache']],
    [14, ['source_rank_history', 'rule_matches', 'webhook_deliveries']],
  ]
  for (const [introduced, tables] of additions) {
    if (version < introduced) for (const table of tables) dropTable(db, table)
  }
  if (version < 22) dropColumn(db, 'article_highlights', 'category')
  if (version < 21) for (const column of ['external_item_id', 'comment_rss_url']) dropColumn(db, 'sources', column)
  if (version < 20) for (const column of ['audio_url', 'audio_mime', 'audio_duration_sec']) dropColumn(db, 'sources', column)
  if (version < 14) for (const column of ['first_seen_at', 'last_seen_at', 'consecutive_runs', 'best_rank', 'prev_rank', 'rank_delta']) dropColumn(db, 'sources', column)
  if (version < 24) {
    db.exec('DROP INDEX IF EXISTS idx_search_index_docs_fts_rowid')
    dropColumn(db, 'sources', 'ai_circle_tier')
    dropColumn(db, 'topics', 'ai_circle_tier')
    dropColumn(db, 'search_index_docs', 'fts_rowid')
  }
  if (version < 25) {
    db.exec('DROP INDEX IF EXISTS idx_article_highlights_review')
    for (const column of ['review_count', 'last_reviewed_at', 'next_review_at', 'review_muted']) {
      dropColumn(db, 'article_highlights', column)
    }
  }
  db.prepare("UPDATE schema_meta SET value=? WHERE key='version'").run(String(version))
}

const migrationProjections: Record<string, string[]> = {
  feeds: ['id', 'url', 'title', 'enabled', 'last_synced_at', 'last_error'],
  sources: ['id', 'url', 'platform', 'region', 'title', 'excerpt', 'published_at', 'captured_at', 'engagement_score', 'sentiment', 'content_hash', 'raw_payload'],
  topics: ['id', 'headline', 'neutral_summary', 'domain_theme', 'tags_json', 'heat_index', 'temperature_gap_score', 'temperature_gap_label', 'sparkline_json', 'has_debate', 'has_swarm', 'updated_at'],
  read_items: ['item_key', 'kind', 'read_at'],
  article_highlights: ['id', 'article_url', 'normalized_url', 'article_title', 'platform', 'quote_text', 'note', 'created_at', 'updated_at'],
}

function projectedHashes(db: DatabaseSync): Record<string, string> {
  return Object.fromEntries(Object.entries(migrationProjections).map(([table, columns]) => {
    const rows = db.prepare(`SELECT ${columns.join(',')} FROM ${table}`).all()
    return [table, rowsHash(rows)]
  }))
}

function seedMigrationRows(db: DatabaseSync): void {
  db.prepare("INSERT INTO feeds(id,url,title,enabled) VALUES('legacy-feed','https://legacy.example/rss','Legacy',1)").run()
  db.prepare("INSERT INTO sources(id,url,platform,region,title,excerpt,published_at,captured_at,sentiment,content_hash,raw_payload) VALUES('legacy-source','https://legacy.example/story','rss','cn','Legacy story','Evidence',?,?,'neutral','legacy-hash','{}')").run(NOW, NOW)
  db.prepare("INSERT INTO topics(id,headline,neutral_summary,tags_json,heat_index,temperature_gap_score,temperature_gap_label,sparkline_json,updated_at) VALUES('legacy-topic','Legacy topic','Summary','[]',1,0,'balanced','[]',?)").run(NOW)
  db.prepare("INSERT INTO read_items(item_key,kind,read_at) VALUES('topic:legacy-topic','topic',?)").run(NOW)
  db.prepare("INSERT INTO article_highlights(id,article_url,normalized_url,article_title,platform,block_index,start_offset,end_offset,quote_text,created_at,updated_at) VALUES('legacy-highlight','https://legacy.example/story','https://legacy.example/story','Legacy','rss',0,0,6,'Legacy',?,?)").run(NOW, NOW)
}

afterEach(() => {
  closeDatabase()
  while (cleanupDirs.length) {
    const dir = cleanupDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('R24 W2 · Backup v1-v4 roundtrip and privacy boundaries', () => {
  it.each([1, 2, 3, 4] as const)('restores schema v%i and compares every included table row hash', (version) => {
    const source = openFixture(`gn-r24-legacy-${version}-`)
    seedCompleteWorkspace(source.db)
    writeSensitiveSettings(source.dir)
    const full = buildFullWorkspaceBackup(source.db)
    const payload = legacyVersion(full, version)
    const validated = validateBackupPayload(payload)
    expect(validated.ok).toBe(true)
    if (!validated.ok) return
    expect(validated.sourceSchemaVersion).toBe(version)
    const expected = backupTableHashes(validated.backup)
    source.db.close()

    const target = openFixture(`gn-r24-legacy-target-${version}-`)
    const imported = restoreFullWorkspaceBackupPayload(payload, { dbInstance: target.db })
    expect(imported.ok).toBe(true)
    const actual = backupTableHashes(buildFullWorkspaceBackup(target.db))
    for (const [table, hash] of Object.entries(expected)) expect(actual[table], table).toBe(hash)
    expect(target.db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('25')
    target.db.close()
  })

  it('exports, clears, imports and re-exports all optional evidence/R19-R23 blocks with identical table hashes', () => {
    const source = openFixture('gn-r24-full-source-')
    seedCompleteWorkspace(source.db)
    writeSensitiveSettings(source.dir)
    const backupPath = join(source.dir, 'backup.json')
    expect(exportFullWorkspaceBackupToFile(backupPath, source.db).ok).toBe(true)
    const parsed = JSON.parse(readFileSync(backupPath, 'utf8')) as unknown
    const validated = validateBackupPayload(parsed)
    expect(validated.ok).toBe(true)
    if (!validated.ok) return
    const before = backupTableHashes(validated.backup)
    for (const table of ['topics', 'sources', 'topic_dossiers', 'web_watch_sources', 'feed_groups', 'saved_searches', 'local_imported_docs']) {
      expect(before[table], table).toBeTruthy()
    }
    const serialized = JSON.stringify(parsed)
    for (const marker of [
      'credentials-vault-marker', 'sk-r24-invalid-placeholder', 'ghp_r24invalidplaceholder', 'cookie-marker',
      'webhook-secret-marker', 'siyuan-secret-marker', 'tts-secret-marker', 'search-secret-marker',
      'smtp-secret-marker', 'sync-secret-marker', 'history-marker', 'comment-marker', 'embedding-marker',
      'stability-marker', 'health-marker', 'offline-body-marker',
    ]) expect(serialized).not.toContain(marker)
    expect(serialized).not.toMatch(/reading_history|external_comment_cache|text_embeddings_cache|stability_events|health_snapshots|credentials\.enc/)
    source.db.close()

    const target = openFixture('gn-r24-full-target-')
    const result = restoreFullWorkspaceBackupFromFile(backupPath, { dbInstance: target.db })
    expect(result.ok).toBe(true)
    const after = backupTableHashes(buildFullWorkspaceBackup(target.db))
    expect(after).toEqual(before)
    for (const table of ['reading_history', 'external_comment_cache', 'text_embeddings_cache', 'stability_events', 'health_snapshots', 'article_cache']) {
      expect(count(target.db, table), table).toBe(0)
    }
    expect(existsSync(join(target.dir, 'credentials.enc'))).toBe(false)
    const restoredSettings = JSON.parse(readFileSync(join(target.dir, 'settings.json'), 'utf8')) as {
      automation: { webhooks: Array<{ hasSecretConfigured: boolean }> }
      vault: { siyuan: { hasTokenConfigured: boolean } }
      reading: { tts: { hasCloudKeyConfigured: boolean } }
      briefing: { smtp: { hasPasswordConfigured: boolean } }
      sync: { hasPassphraseConfigured: boolean; webdav: { hasSecretConfigured: boolean } }
    }
    expect(restoredSettings.automation.webhooks[0]?.hasSecretConfigured).toBe(false)
    expect(restoredSettings.vault.siyuan.hasTokenConfigured).toBe(false)
    expect(restoredSettings.reading.tts.hasCloudKeyConfigured).toBe(false)
    expect(restoredSettings.briefing.smtp.hasPasswordConfigured).toBe(false)
    expect(restoredSettings.sync.hasPassphraseConfigured).toBe(false)
    expect(restoredSettings.sync.webdav.hasSecretConfigured).toBe(false)
    expect(target.db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('25')
    target.db.close()
  })
})

describe('R24 W2 · v13-v23 migration fidelity and failure recovery', () => {
  it.each(Array.from({ length: 11 }, (_, index) => index + 13))('v%i keeps stable table row hashes after migration to v24', (version) => {
    const db = new DatabaseSync(':memory:')
    try {
      migrateDatabase(db)
      seedMigrationRows(db)
      downgradeShape(db, version)
      const before = projectedHashes(db)
      migrateDatabase(db)
      expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('25')
      expect(projectedHashes(db)).toEqual(before)
      migrateDatabase(db)
      expect(projectedHashes(db)).toEqual(before)
    } finally {
      db.close()
    }
  })

  it('injects ENOSPC during a real v22 upgrade and restores the pre-migration snapshot after confirmation', () => {
    const fixture = openFixture('gn-r24-migration-failure-')
    seedMigrationRows(fixture.db)
    downgradeShape(fixture.db, 22)
    fixture.db.exec(`CREATE TRIGGER fail_v24_enospc BEFORE INSERT ON schema_meta
      WHEN NEW.value='24' BEGIN SELECT RAISE(ABORT,'ENOSPC'); END`)
    const before = projectedHashes(fixture.db)
    fixture.db.close()
    electronStub.choices = [2, 1]

    expect(prepareDatabase()).toBe(false)
    expect(listSnapshots(fixture.dbPath)).toHaveLength(1)
    const preserved = readdirSync(join(fixture.dir, 'db-snapshots')).find((name) => name.startsWith('before-restore-'))
    expect(preserved).toBeTruthy()
    const restored = new DatabaseSync(fixture.dbPath)
    try {
      expect(restored.prepare('PRAGMA quick_check').get()?.quick_check).toBe('ok')
      expect(restored.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('22')
      expect(projectedHashes(restored)).toEqual(before)
      restored.prepare("INSERT INTO feeds(id,url,title) VALUES('after-restore','https://legacy.example/after','Writable v22')").run()
    } finally {
      restored.close()
    }
  })
})

describe('R24 W2 · R21 local sync and R23 automatic backup on SQLite v23', () => {
  it('keeps local folder sync functional on v23 without exporting device-local tables', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gn-r24-sync-'))
    cleanupDirs.push(dir)
    electronStub.root = dir
    const a = new DatabaseSync(':memory:')
    const b = new DatabaseSync(':memory:')
    try {
      migrateDatabase(a)
      migrateDatabase(b)
      a.prepare("INSERT INTO article_highlights(id,article_url,normalized_url,article_title,platform,block_index,start_offset,end_offset,quote_text,category,created_at,updated_at) VALUES('sync-highlight','https://sync.example/story','https://sync.example/story','Sync','rss',0,0,4,'Sync','insight',?,?)").run(NOW, NOW)
      a.prepare("INSERT INTO stability_events(id,kind,severity,created_at) VALUES('local-only','renderer-gone','warn',?)").run(NOW)
      const folder = join(dir, 'shared')
      expect(syncLocalFolderSync(a, { folderPath: folder, deviceId: 'a', now: new Date(NOW) }).ok).toBe(true)
      const wire = readFileSync(join(folder, 'glassnews-sync', 'devices', 'a.json'), 'utf8')
      expect(wire).not.toMatch(/stability_events|health_snapshots|reading_history|external_comment_cache|text_embeddings_cache|local-only/)
      expect(syncLocalFolderSync(b, { folderPath: folder, deviceId: 'b', now: new Date(NOW) }).ok).toBe(true)
      expect(b.prepare("SELECT note,category FROM article_highlights WHERE id='sync-highlight'").get()).toMatchObject({ category: 'insight' })
      for (const db of [a, b]) expect(db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('25')
    } finally {
      a.close()
      b.close()
    }
  })

  it('writes a restorable v4 automatic backup from v23, coalesces ticks and persists lastRunAt', async () => {
    const source = openFixture('gn-r24-auto-source-')
    seedMigrationRows(source.db)
    let settings: unknown = { appearance: { paperTheme: 'studio-white' }, backup: { autoBackup: { enabled: true, cadence: 'daily', keepCount: 3 } } }
    let builds = 0
    const runner = createAutoBackupRunner({
      readSettings: () => settings,
      writeSettings: (next) => { settings = next },
      dir: join(source.dir, 'auto-backups'),
      buildBackup: () => { builds += 1; return buildFullWorkspaceBackup(source.db) },
      nowMs: () => Date.parse(NOW),
      isPortable: false,
      isTest: false,
    })
    const [first, duplicate] = await Promise.all([runner(), runner()])
    expect(first.ran).toBe(true)
    expect(duplicate).toEqual(first)
    expect(builds).toBe(1)
    expect((settings as { backup: { autoBackup: { lastRunAt: string } } }).backup.autoBackup.lastRunAt).toBe(NOW)
    expect((await runner()).reason).toBe('not_due')
    expect(builds).toBe(1)
    const payload = JSON.parse(readFileSync(first.filePath!, 'utf8')) as unknown
    expect(validateBackupPayload(payload).ok).toBe(true)
    source.db.close()

    const target = openFixture('gn-r24-auto-target-')
    const restored = restoreFullWorkspaceBackupFromFile(first.filePath!, { dbInstance: target.db })
    expect(restored.ok).toBe(true)
    expect(target.db.prepare("SELECT id FROM feeds WHERE id='legacy-feed'").get()?.id).toBe('legacy-feed')
    expect(target.db.prepare("SELECT value FROM schema_meta WHERE key='version'").get()?.value).toBe('25')
    target.db.close()
  })
})
