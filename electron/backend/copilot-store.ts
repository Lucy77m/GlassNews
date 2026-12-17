import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type {
  CopilotCitation,
  CopilotMessage,
  CopilotMode,
  CopilotMessageRole,
  CopilotMessageStatus,
  CopilotScopeKind,
  CopilotSession,
} from '../../src/contracts/r20'

type Row = Record<string, unknown>

function parseCitations(raw: unknown): CopilotCitation[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as CopilotCitation[]) : []
  } catch {
    return []
  }
}

function rowToSession(row: Row): CopilotSession {
  const session: CopilotSession = {
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    scopeKind: (String(row.scope_kind ?? 'query') as CopilotScopeKind),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
  }
  if (row.scope_entity_id != null) session.scopeEntityId = String(row.scope_entity_id)
  if (row.scope_url != null) session.scopeUrl = String(row.scope_url)
  if (row.message_count != null) session.messageCount = Number(row.message_count)
  return session
}

function rowToMessage(row: Row): CopilotMessage {
  const message: CopilotMessage = {
    id: String(row.id ?? ''),
    sessionId: String(row.session_id ?? ''),
    role: String(row.role ?? 'assistant') as CopilotMessageRole,
    mode: String(row.mode ?? 'local_evidence') as CopilotMode,
    content: String(row.content ?? ''),
    citations: parseCitations(row.citations_json),
    status: String(row.status ?? 'completed') as CopilotMessageStatus,
    tokenBudget: Number(row.token_budget ?? 0),
    tokensUsed: Number(row.tokens_used ?? 0),
    usageEstimated: Number(row.usage_estimated ?? 0) === 1,
    createdAt: String(row.created_at ?? ''),
  }
  if (row.provider_id) message.providerId = String(row.provider_id)
  if (row.model) message.model = String(row.model)
  if (row.error_code != null) message.errorCode = String(row.error_code)
  if (row.error_message != null) message.errorMessage = String(row.error_message)
  return message
}

export interface CreateCopilotSessionInput {
  title: string
  scopeKind?: CopilotScopeKind
  scopeEntityId?: string
  scopeUrl?: string
}

export function createCopilotSession(
  db: DatabaseSync,
  input: CreateCopilotSessionInput,
  nowIso = new Date().toISOString(),
): CopilotSession {
  const id = `cs-${randomUUID()}`
  const title = String(input.title ?? '').trim().slice(0, 120) || '未命名会话'
  db.prepare(`
    INSERT INTO copilot_sessions (id, title, scope_kind, scope_entity_id, scope_url, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    title,
    input.scopeKind ?? 'query',
    input.scopeEntityId ?? null,
    input.scopeUrl ?? null,
    nowIso,
    nowIso,
  )
  return {
    id,
    title,
    scopeKind: input.scopeKind ?? 'query',
    ...(input.scopeEntityId ? { scopeEntityId: input.scopeEntityId } : {}),
    ...(input.scopeUrl ? { scopeUrl: input.scopeUrl } : {}),
    createdAt: nowIso,
    updatedAt: nowIso,
  }
}

export function getCopilotSession(db: DatabaseSync, sessionId: string): CopilotSession | null {
  try {
    const row = db
      .prepare("SELECT s.*, (SELECT COUNT(*) FROM copilot_messages m WHERE m.session_id = s.id) AS message_count FROM copilot_sessions s WHERE s.id = ?")
      .get(sessionId) as Row | undefined
    return row ? rowToSession(row) : null
  } catch {
    return null
  }
}

export function listCopilotSessions(db: DatabaseSync, limit = 50): CopilotSession[] {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(limit)))
  try {
    const rows = db.prepare(`
      SELECT s.*, (SELECT COUNT(*) FROM copilot_messages m WHERE m.session_id = s.id) AS message_count
      FROM copilot_sessions s ORDER BY s.updated_at DESC LIMIT ?
    `).all(safeLimit) as Row[]
    return rows.map(rowToSession)
  } catch {
    return []
  }
}

export function touchCopilotSession(db: DatabaseSync, sessionId: string, title?: string, nowIso = new Date().toISOString()): void {
  try {
    if (title) {
      db.prepare('UPDATE copilot_sessions SET updated_at = ?, title = ? WHERE id = ?').run(nowIso, title, sessionId)
    } else {
      db.prepare('UPDATE copilot_sessions SET updated_at = ? WHERE id = ?').run(nowIso, sessionId)
    }
  } catch {
    // ignore touch failure
  }
}

export function deleteCopilotSession(db: DatabaseSync, sessionId: string): boolean {
  try {
    const result = db.prepare('DELETE FROM copilot_sessions WHERE id = ?').run(sessionId)
    return Number(result.changes ?? 0) > 0
  } catch {
    return false
  }
}

export interface InsertCopilotMessageInput {
  sessionId: string
  role: CopilotMessageRole
  mode: CopilotMode
  content: string
  citations?: CopilotCitation[]
  providerId?: string
  model?: string
  status?: CopilotMessageStatus
  tokenBudget?: number
  tokensUsed?: number
  usageEstimated?: boolean
  errorCode?: string
  errorMessage?: string
  createdAt?: string
}

export function insertCopilotMessage(
  db: DatabaseSync,
  input: InsertCopilotMessageInput,
  nowIso = new Date().toISOString(),
): CopilotMessage {
  const id = `cm-${randomUUID()}`
  const createdAt = input.createdAt ?? nowIso
  db.prepare(`
    INSERT INTO copilot_messages (
      id, session_id, role, mode, content, citations_json, provider_id, model, status,
      token_budget, tokens_used, usage_estimated, error_code, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.sessionId,
    input.role,
    input.mode,
    input.content,
    JSON.stringify(input.citations ?? []),
    input.providerId ?? '',
    input.model ?? '',
    input.status ?? 'completed',
    input.tokenBudget ?? 0,
    input.tokensUsed ?? 0,
    input.usageEstimated ? 1 : 0,
    input.errorCode ?? null,
    input.errorMessage ?? null,
    createdAt,
  )
  touchCopilotSession(db, input.sessionId, undefined, nowIso)
  return {
    id,
    sessionId: input.sessionId,
    role: input.role,
    mode: input.mode,
    content: input.content,
    citations: input.citations ?? [],
    ...(input.providerId ? { providerId: input.providerId } : {}),
    ...(input.model ? { model: input.model } : {}),
    status: input.status ?? 'completed',
    tokenBudget: input.tokenBudget ?? 0,
    tokensUsed: input.tokensUsed ?? 0,
    usageEstimated: Boolean(input.usageEstimated),
    ...(input.errorCode ? { errorCode: input.errorCode } : {}),
    ...(input.errorMessage ? { errorMessage: input.errorMessage } : {}),
    createdAt,
  }
}

export interface UpdateCopilotMessagePatch {
  content?: string
  citations?: CopilotCitation[]
  status?: CopilotMessageStatus
  tokensUsed?: number
  usageEstimated?: boolean
  errorCode?: string | null
  errorMessage?: string | null
  providerId?: string
  model?: string
}

export function updateCopilotMessage(
  db: DatabaseSync,
  messageId: string,
  patch: UpdateCopilotMessagePatch,
  nowIso = new Date().toISOString(),
): CopilotMessage | null {
  const existing = getCopilotMessage(db, messageId)
  if (!existing) return null
  const next: CopilotMessage = {
    ...existing,
    content: patch.content ?? existing.content,
    citations: patch.citations ?? existing.citations,
    status: patch.status ?? existing.status,
    tokensUsed: patch.tokensUsed ?? existing.tokensUsed,
    usageEstimated: patch.usageEstimated ?? existing.usageEstimated,
    providerId: patch.providerId ?? existing.providerId,
    model: patch.model ?? existing.model,
  }
  if (patch.errorCode === null) delete next.errorCode
  else if (patch.errorCode !== undefined) next.errorCode = patch.errorCode
  if (patch.errorMessage === null) delete next.errorMessage
  else if (patch.errorMessage !== undefined) next.errorMessage = patch.errorMessage
  db.prepare(`
    UPDATE copilot_messages
    SET content = ?, citations_json = ?, provider_id = ?, model = ?, status = ?,
        token_budget = ?, tokens_used = ?, usage_estimated = ?, error_code = ?, error_message = ?
    WHERE id = ?
  `).run(
    next.content,
    JSON.stringify(next.citations),
    next.providerId ?? '',
    next.model ?? '',
    next.status,
    next.tokenBudget,
    next.tokensUsed,
    next.usageEstimated ? 1 : 0,
    next.errorCode ?? null,
    next.errorMessage ?? null,
    messageId,
  )
  touchCopilotSession(db, existing.sessionId, undefined, nowIso)
  return next
}

export function getCopilotMessage(db: DatabaseSync, messageId: string): CopilotMessage | null {
  try {
    const row = db.prepare('SELECT * FROM copilot_messages WHERE id = ?').get(messageId) as Row | undefined
    return row ? rowToMessage(row) : null
  } catch {
    return null
  }
}

export function listCopilotMessages(db: DatabaseSync, sessionId: string, limit = 200): CopilotMessage[] {
  try {
    const rows = db
      .prepare('SELECT * FROM copilot_messages WHERE session_id = ? ORDER BY created_at ASC, rowid ASC LIMIT ?')
      .all(sessionId, Math.min(500, Math.max(1, limit))) as Row[]
    return rows.map(rowToMessage)
  } catch {
    return []
  }
}
