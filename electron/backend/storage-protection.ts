import { app } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { normalizeReadUrl } from '../../src/lib/read-state-keys'
import { type DbRow } from './database'

interface ProtectedEntities {
  topicIds: Set<string>
  sourceIds: Set<string>
  urls: Set<string>
  githubRepoKeys: Set<string>
  savedUrls: Set<string>
}

export function addProtectedUrl(set: Set<string>, rawUrl: unknown): void {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return
  set.add(rawUrl)
  const normalized = normalizeReadUrl(rawUrl)
  if (normalized) set.add(normalized)
}

export function hasProtectedUrl(set: ReadonlySet<string>, rawUrl: string): boolean {
  if (!rawUrl) return false
  if (set.has(rawUrl)) return true
  const normalized = normalizeReadUrl(rawUrl)
  return Boolean(normalized && set.has(normalized))
}

function ingestWorkspacePayload(payload: unknown, target: ProtectedEntities): void {
  if (!payload || typeof payload !== 'object') return
  const ws = payload as Record<string, unknown>

  if (Array.isArray(ws.snapshots)) {
    for (const snapshot of ws.snapshots) {
      if (['manual','manual_save'].includes(snapshot?.trigger) && typeof snapshot.topicId === 'string') {
        target.topicIds.add(snapshot.topicId)
      }
    }
  }
  // 1. trackings where status !== 'untracked' or pinned === true
  const trackings = ws.trackings
  if (trackings && typeof trackings === 'object') {
    for (const [key, value] of Object.entries(trackings as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const item = value as Record<string, unknown>
      const status = typeof item.status === 'string' ? item.status : 'untracked'
      const pinned = item.pinned === true
      if (status !== 'untracked' || pinned) {
        if (typeof item.topicId === 'string' && item.topicId) {
          target.topicIds.add(item.topicId)
        }
        if (key) target.topicIds.add(key)
      }
    }
  }

  // 2. customClusters
  if (Array.isArray(ws.customClusters)) {
    for (const cluster of ws.customClusters) {
      if (!cluster || typeof cluster !== 'object') continue
      const c = cluster as Record<string, unknown>
      if (typeof c.id === 'string' && c.id) target.topicIds.add(c.id)
      if (Array.isArray(c.sources)) {
        for (const src of c.sources) {
          if (!src || typeof src !== 'object') continue
          const s = src as Record<string, unknown>
          if (typeof s.id === 'string' && s.id) target.sourceIds.add(s.id)
          addProtectedUrl(target.urls, s.url)
        }
      }
    }
  }

  // 3. savedArticles
  if (Array.isArray(ws.savedArticles)) {
    for (const article of ws.savedArticles) {
      if (!article || typeof article !== 'object') continue
      const a = article as Record<string, unknown>
      if (typeof a.id === 'string' && a.id) target.sourceIds.add(a.id)
      addProtectedUrl(target.urls, a.url)
      if (typeof a.url === 'string' && a.url) target.savedUrls.add(a.url)
      if (typeof a.clusterId === 'string' && a.clusterId) target.topicIds.add(a.clusterId)
    }
  }

  // 4. capsules (prediction capsules)
  if (Array.isArray(ws.capsules)) {
    for (const capsule of ws.capsules) {
      if (!capsule || typeof capsule !== 'object') continue
      const cap = capsule as Record<string, unknown>
      if (typeof cap.topicId === 'string' && cap.topicId) target.topicIds.add(cap.topicId)
      if (typeof cap.clusterId === 'string' && cap.clusterId) target.topicIds.add(cap.clusterId)
    }
  }

  // 5. appendedSourcesByCluster
  const appended = ws.appendedSourcesByCluster
  if (appended && typeof appended === 'object') {
    for (const [clusterId, sources] of Object.entries(appended as Record<string, unknown>)) {
      if (!Array.isArray(sources) || sources.length === 0) continue
      target.topicIds.add(clusterId)
      for (const src of sources) {
        if (!src || typeof src !== 'object') continue
        const s = src as Record<string, unknown>
        if (typeof s.id === 'string' && s.id) target.sourceIds.add(s.id)
        addProtectedUrl(target.urls, s.url)
      }
    }
  }
}

export function collectProtectedEntities(
  db: DatabaseSync,
  userDataDir?: string,
): ProtectedEntities {
  const result: ProtectedEntities = {
    topicIds: new Set<string>(),
    sourceIds: new Set<string>(),
    urls: new Set<string>(),
    githubRepoKeys: new Set<string>(),
    savedUrls: new Set<string>(),
  }

  // SQLite workspace_state table
  try {
    const wsRow = db
      .prepare('SELECT payload FROM workspace_state WHERE id = 1')
      .get() as DbRow | undefined
    if (typeof wsRow?.payload === 'string' && wsRow.payload) {
      ingestWorkspacePayload(JSON.parse(wsRow.payload), result)
    }
  } catch (error) {
    throw error
  }

  // File-backed workspace.json (if present in userData)
  try {
    const resolvedDir = userDataDir ?? app.getPath('userData')
    const wsFile = join(resolvedDir, 'workspace.json')
    if (existsSync(wsFile)) {
      const raw = readFileSync(wsFile, 'utf8')
      ingestWorkspacePayload(JSON.parse(raw), result)
    }
  } catch (error) {
    throw error
  }

  // debate_runs linked topics
  try {
    const debateRows = db.prepare('SELECT DISTINCT topic_id FROM debate_runs').all() as DbRow[]
    for (const row of debateRows) {
      if (typeof row.topic_id === 'string' && row.topic_id) {
        result.topicIds.add(row.topic_id)
      }
    }
  } catch (error) {
    throw error
  }

  // R10: swarm_runs / swarm_interviews 关联议题不参与留存清理与重算合并
  try {
    const swarmRows = db.prepare('SELECT DISTINCT topic_id FROM swarm_runs').all() as DbRow[]
    for (const row of swarmRows) {
      if (typeof row.topic_id === 'string' && row.topic_id) {
        result.topicIds.add(row.topic_id)
      }
    }
    const interviewRows = db
      .prepare('SELECT DISTINCT cluster_id FROM swarm_interviews')
      .all() as DbRow[]
    for (const row of interviewRows) {
      if (typeof row.cluster_id === 'string' && row.cluster_id) {
        result.topicIds.add(row.cluster_id)
      }
    }
  } catch (error) {
    throw error
  }

  // github_tracked_repos
  try {
    const ghRows = db.prepare('SELECT key FROM github_tracked_repos').all() as DbRow[]
    for (const row of ghRows) {
      if (typeof row.key === 'string' && row.key) {
        result.githubRepoKeys.add(row.key.toLowerCase())
      }
    }
  } catch (error) {
    throw error
  }

  // R8: article_highlights (articles with highlights are protected from retention pruning)
  try {
    const hlRows = db
      .prepare('SELECT DISTINCT article_url, normalized_url FROM article_highlights')
      .all() as DbRow[]
    for (const row of hlRows) {
      addProtectedUrl(result.urls, row.article_url)
      addProtectedUrl(result.urls, row.normalized_url)
    }
  } catch (error) {
    throw error
  }

  // R8: offline_pinned articles in article_cache
  try {
    const pinnedRows = db
      .prepare('SELECT url FROM article_cache WHERE COALESCE(offline_pinned, 0) = 1')
      .all() as DbRow[]
    for (const row of pinnedRows) {
      addProtectedUrl(result.urls, row.url)
    }
  } catch (error) {
    throw error
  }

  for (const row of db.prepare(`
    SELECT topic_id AS id FROM topic_snapshots WHERE trigger IN ('manual','manual_save')
    UNION SELECT topic_id FROM topic_sources JOIN sources ON sources.id=source_id WHERE platform='manual'
    UNION SELECT value FROM daily_briefings,json_tree(payload_json) WHERE key='topicId' AND type='text'
  `).iterate()) result.topicIds.add(String(row.id))

  // R18: 用户手动覆写过传闻状态的事件受留存保护
  try {
    const rumorOverrideRows = db
      .prepare('SELECT topic_id FROM topic_rumor_state WHERE user_override_state IS NOT NULL')
      .all() as DbRow[]
    for (const row of rumorOverrideRows) {
      if (typeof row.topic_id === 'string' && row.topic_id) {
        result.topicIds.add(row.topic_id)
      }
    }
  } catch {
    // 兼容未迁移到 v17 的最小测试库
  }

  // R19: 选题单内引用的议题、收藏文章与关联 URL 受留存保护
  try {
    const dossierRows = db
      .prepare('SELECT item_kind, entity_id, url FROM dossier_items')
      .all() as DbRow[]
    for (const row of dossierRows) {
      const kind = typeof row.item_kind === 'string' ? row.item_kind : ''
      const entityId = typeof row.entity_id === 'string' ? row.entity_id : ''
      if (kind === 'topic' && entityId) {
        result.topicIds.add(entityId)
      } else if (kind === 'saved' && entityId) {
        result.sourceIds.add(entityId)
      }
      addProtectedUrl(result.urls, row.url)
    }
  } catch {
    // 兼容未迁移到 v18 的最小测试库
  }
  // R20: 副驾驶会话引用的议题与文章受留存保护
  try {
    const sessionRows = db
      .prepare('SELECT scope_kind, scope_entity_id, scope_url FROM copilot_sessions')
      .all() as DbRow[]
    for (const row of sessionRows) {
      const scopeKind = typeof row.scope_kind === 'string' ? row.scope_kind : ''
      if (scopeKind === 'topic' && typeof row.scope_entity_id === 'string' && row.scope_entity_id) {
        result.topicIds.add(row.scope_entity_id)
      }
      if (typeof row.scope_url === 'string' && row.scope_url) {
        addProtectedUrl(result.urls, row.scope_url)
      }
    }
  } catch {
    // 兼容未迁移到 v19 的最小测试库
  }
  // R21: 本地周报关联议题受留存保护
  try {
    const reviewRows = db.prepare('SELECT topic_ids_json FROM weekly_reviews').all() as DbRow[]
    for (const row of reviewRows) {
      const raw = typeof row.topic_ids_json === 'string' ? row.topic_ids_json : '[]'
      try {
        const parsed = JSON.parse(raw) as unknown
        if (Array.isArray(parsed)) {
          for (const id of parsed) {
            if (typeof id === 'string' && id) result.topicIds.add(id)
          }
        }
      } catch {
        // 忽略损坏的 topic_ids_json
      }
    }
  } catch {
    // 兼容未迁移到 v20 的最小测试库
  }
  // R23: 人工合并/拆分纠偏（活动记录）与本地导入文档受留存保护
  try {
    const overrideRows = db
      .prepare('SELECT source_id, from_topic_id, to_topic_id FROM topic_curation_overrides WHERE active = 1')
      .all() as DbRow[]
    for (const row of overrideRows) {
      if (typeof row.from_topic_id === 'string' && row.from_topic_id) {
        result.topicIds.add(row.from_topic_id)
      }
      if (typeof row.to_topic_id === 'string' && row.to_topic_id) {
        result.topicIds.add(row.to_topic_id)
      }
      if (typeof row.source_id === 'string' && row.source_id) {
        result.sourceIds.add(row.source_id)
      }
    }
  } catch {
    // 兼容未迁移到 v22 的最小测试库
  }
  try {
    const localDocRows = db.prepare('SELECT doc_url FROM local_imported_docs').all() as DbRow[]
    for (const row of localDocRows) {
      addProtectedUrl(result.urls, row.doc_url)
    }
  } catch {
    // 兼容未迁移到 v22 的最小测试库
  }

  // Expand protected topics -> their linked sources and source URLs
  if (result.topicIds.size > 0) {
    try {
      const stmt = db.prepare(
        'SELECT ts.source_id, s.url FROM topic_sources ts LEFT JOIN sources s ON s.id = ts.source_id WHERE ts.topic_id = ?',
      )
      for (const topicId of result.topicIds) {
        const rows = stmt.all(topicId) as DbRow[]
        for (const row of rows) {
          if (typeof row.source_id === 'string' && row.source_id) {
            result.sourceIds.add(row.source_id)
          }
          addProtectedUrl(result.urls, row.url)
        }
      }
    } catch (error) {
    throw error
    }
  }

  return result
}
