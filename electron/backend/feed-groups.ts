import { createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  FeedGroupAssignInput,
  FeedGroupAssignResult,
  FeedGroupMemberView,
  FeedGroupNode,
  FeedGroupsListResult,
} from '../../src/contracts/r22'
import type { DbRow } from './database'

type RawGroupRow = {
  id: string
  name: string
  parentId: string | null
  sortOrder: number
}

function readGroupRows(db: DatabaseSync): RawGroupRow[] {
  const rows = db
    .prepare('SELECT id, name, parent_id, sort_order FROM feed_groups ORDER BY sort_order ASC, id ASC')
    .all() as DbRow[]
  return rows
    .map((row) => ({
      id: String(row.id ?? ''),
      name: String(row.name ?? '').trim() || '未命名文件夹',
      parentId: row.parent_id == null || String(row.parent_id) === '' ? null : String(row.parent_id),
      sortOrder: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
    }))
    .filter((row) => row.id)
}

function readMemberRows(db: DatabaseSync): Map<string, FeedGroupMemberView[]> {
  const rows = db
    .prepare('SELECT group_id, feed_url, feed_title FROM feed_group_members ORDER BY created_at ASC, feed_url ASC')
    .all() as DbRow[]
  const byGroup = new Map<string, FeedGroupMemberView[]>()
  for (const row of rows) {
    const groupId = String(row.group_id ?? '')
    const feedUrl = String(row.feed_url ?? '').trim()
    if (!groupId || !feedUrl) continue
    const list = byGroup.get(groupId) ?? []
    list.push({ feedUrl, feedTitle: String(row.feed_title ?? '').trim() || feedUrl })
    byGroup.set(groupId, list)
  }
  return byGroup
}

function computePaths(rows: RawGroupRow[]): Map<string, { path: string; depth: number }> {
  const byId = new Map(rows.map((row) => [row.id, row]))
  const result = new Map<string, { path: string; depth: number }>()
  for (const row of rows) {
    const chain: RawGroupRow[] = []
    const seen = new Set<string>([row.id])
    let current: RawGroupRow | undefined = row
    while (current) {
      chain.unshift(current)
      const parentId = current.parentId
      if (!parentId || seen.has(parentId)) break
      const parent = byId.get(parentId)
      if (!parent) break
      seen.add(parentId)
      current = parent
    }
    result.set(row.id, {
      path: chain.map((item) => item.name).join(' / '),
      depth: chain.length - 1,
    })
  }
  return result
}

export function listFeedGroups(db: DatabaseSync): FeedGroupsListResult {
  const rows = readGroupRows(db)
  const memberMap = readMemberRows(db)
  const pathMap = computePaths(rows)
  const childrenByParent = new Map<string | null, RawGroupRow[]>()
  const rowIds = new Set(rows.map((row) => row.id))
  for (const row of rows) {
    const key = row.parentId && rowIds.has(row.parentId) ? row.parentId : null
    const list = childrenByParent.get(key) ?? []
    list.push(row)
    childrenByParent.set(key, list)
  }
  const ordered: FeedGroupNode[] = []
  const visited = new Set<string>()
  const visit = (parentId: string | null) => {
    for (const row of childrenByParent.get(parentId) ?? []) {
      if (visited.has(row.id)) continue
      visited.add(row.id)
      const members = memberMap.get(row.id) ?? []
      const info = pathMap.get(row.id) ?? { path: row.name, depth: 0 }
      ordered.push({
        id: row.id,
        name: row.name,
        ...(row.parentId && rowIds.has(row.parentId) ? { parentId: row.parentId } : {}),
        path: info.path,
        depth: info.depth,
        sortOrder: row.sortOrder,
        memberCount: members.length,
        members,
      })
      visit(row.id)
    }
  }
  visit(null)
  for (const row of rows) {
    if (visited.has(row.id)) continue
    const members = memberMap.get(row.id) ?? []
    const info = pathMap.get(row.id) ?? { path: row.name, depth: 0 }
    ordered.push({
      id: row.id,
      name: row.name,
      path: info.path,
      depth: info.depth,
      sortOrder: row.sortOrder,
      memberCount: members.length,
      members,
    })
  }
  return { groups: ordered }
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function manualGroupId(parentId: string | null, name: string): string {
  const digest = createHash('sha1').update(`${parentId ?? 'root'}|${name}`).digest('hex').slice(0, 16)
  return `manual:${digest}`
}

export function assignFeedUrlToGroup(
  db: DatabaseSync,
  input: FeedGroupAssignInput,
  nowIso: string = new Date().toISOString(),
): FeedGroupAssignResult {
  const feedUrl = typeof input?.feedUrl === 'string' ? input.feedUrl.trim().slice(0, 2048) : ''
  if (!feedUrl || !isHttpUrl(feedUrl)) return { ok: false, error: 'invalid_url' }
  const feedTitle = typeof input.feedTitle === 'string' ? input.feedTitle.trim().slice(0, 160) : ''
  const groupIdInput = typeof input.groupId === 'string' ? input.groupId.trim() : ''
  const groupName = typeof input.groupName === 'string' ? input.groupName.trim().slice(0, 120) : ''
  const parentIdInput = typeof input.parentId === 'string' ? input.parentId.trim() : ''

  const rows = readGroupRows(db)
  const byId = new Map(rows.map((row) => [row.id, row]))
  let targetId = ''

  if (groupIdInput) {
    if (!byId.has(groupIdInput)) return { ok: false, error: 'group_not_found' }
    targetId = groupIdInput
  } else if (groupName) {
    const parentId = parentIdInput || null
    if (parentId && !byId.has(parentId)) return { ok: false, error: 'parent_not_found' }
    const existing = rows.find(
      (row) => row.name === groupName && (row.parentId ?? null) === parentId,
    )
    if (existing) {
      targetId = existing.id
    } else {
      targetId = manualGroupId(parentId, groupName)
      const siblingCount = rows.filter((row) => (row.parentId ?? null) === parentId).length
      db.prepare(
        `INSERT INTO feed_groups (id, name, parent_id, sort_order, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'manual', ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, parent_id = excluded.parent_id, updated_at = excluded.updated_at`,
      ).run(targetId, groupName, parentId, siblingCount, nowIso, nowIso)
      rows.push({ id: targetId, name: groupName, parentId, sortOrder: siblingCount })
      byId.set(targetId, { id: targetId, name: groupName, parentId, sortOrder: siblingCount })
    }
  } else {
    return { ok: false, error: 'group_required' }
  }

  db.prepare(
    `INSERT INTO feed_group_members (group_id, feed_url, feed_title, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(group_id, feed_url) DO UPDATE SET
       feed_title = CASE WHEN excluded.feed_title <> '' THEN excluded.feed_title ELSE feed_group_members.feed_title END`,
  ).run(targetId, feedUrl, feedTitle || feedUrl, nowIso)
  db.prepare('UPDATE feed_groups SET updated_at = ? WHERE id = ?').run(nowIso, targetId)

  const pathMap = computePaths(readGroupRows(db))
  return { ok: true, groupId: targetId, groupPath: pathMap.get(targetId)?.path ?? byId.get(targetId)?.name ?? groupName }
}
