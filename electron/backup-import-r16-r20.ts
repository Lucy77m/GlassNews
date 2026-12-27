import type { DatabaseSync } from 'node:sqlite'
import type {
  BackupArticleHighlightRow,
  BackupDailyBriefingRow,
  BackupDossierDraftRow,
  BackupDossierItemRow,
  BackupDossiersBlock,
  BackupCopilotMessageRow,
  BackupCopilotSessionRow,
  BackupR20Block,
  BackupReadingProgressRow,
  BackupSearchWatchFeedRow,
  BackupSwarmInterviewRow,
  BackupSwarmRunRow,
  BackupTopicDossierRow,
  BackupWebWatchSourceRow,
  GlassNewsBackupV4,
} from './backup-types'
import {
  isPlainObject,
  redactNullableSecretText,
  sanitizeBackupUrl,
  sanitizeBriefingPayloadJson,
  sanitizeSwarmPayloadJson,
} from './backup-sanitize'

/**
 * 备份 v2–v4 校验与恢复（R8–R20 域）：高亮、阅读进度、晨报、推演、选题单、网页监测/搜索源/副驾驶。
 * 从 backup-import.ts 按域拆分而来，保持既有校验语义与错误文案。
 */

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string }

const HIGHLIGHT_CATEGORIES = new Set(['fact', 'insight', 'quote', 'verify'])

export function parseArticleHighlights(raw: unknown): ParseResult<BackupArticleHighlightRow[]> {
  const out: BackupArticleHighlightRow[] = []
  if (raw === undefined) return { ok: true, value: out }
  if (!Array.isArray(raw)) return { ok: false, error: '备份中的 articleHighlights 字段必须为数组' }
  for (const row of raw as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.article_url !== 'string' || typeof row.quote_text !== 'string') {
      return { ok: false, error: '备份中的 articleHighlights 记录字段不完整' }
    }
    const cleanUrl = sanitizeBackupUrl(row.article_url)
    const category = typeof row.category === 'string' && HIGHLIGHT_CATEGORIES.has(row.category) ? row.category : 'quote'
    out.push({
      id: row.id,
      article_url: cleanUrl,
      normalized_url:
        typeof row.normalized_url === 'string' && row.normalized_url.trim()
          ? sanitizeBackupUrl(row.normalized_url)
          : cleanUrl,
      article_title: typeof row.article_title === 'string' ? row.article_title : '',
      platform: typeof row.platform === 'string' ? row.platform : '',
      source_label: typeof row.source_label === 'string' ? row.source_label : null,
      block_index: typeof row.block_index === 'number' ? row.block_index : 0,
      start_offset: typeof row.start_offset === 'number' ? row.start_offset : 0,
      end_offset: typeof row.end_offset === 'number' ? row.end_offset : 0,
      quote_text: row.quote_text,
      prefix_text: typeof row.prefix_text === 'string' ? row.prefix_text : '',
      suffix_text: typeof row.suffix_text === 'string' ? row.suffix_text : '',
      color: typeof row.color === 'string' ? row.color : 'amber',
      note: typeof row.note === 'string' ? (redactNullableSecretText(row.note) ?? '') : '',
      category,
      review_count: typeof row.review_count === 'number' && Number.isFinite(row.review_count) ? Math.max(0, Math.floor(row.review_count)) : 0,
      last_reviewed_at: typeof row.last_reviewed_at === 'string' ? row.last_reviewed_at : null,
      next_review_at: typeof row.next_review_at === 'string' ? row.next_review_at : null,
      review_muted: row.review_muted === 1 || row.review_muted === true ? 1 : 0,
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    })
  }
  return { ok: true, value: out }
}

export function parseReadingProgress(raw: unknown): ParseResult<BackupReadingProgressRow[]> {
  const out: BackupReadingProgressRow[] = []
  if (raw === undefined) return { ok: true, value: out }
  if (!Array.isArray(raw)) return { ok: false, error: '备份中的 readingProgress 字段必须为数组' }
  for (const row of raw as unknown[]) {
    if (!isPlainObject(row) || typeof row.normalized_url !== 'string' || typeof row.article_url !== 'string') {
      return { ok: false, error: '备份中的 readingProgress 记录字段不完整' }
    }
    out.push({
      normalized_url: sanitizeBackupUrl(row.normalized_url),
      article_url: sanitizeBackupUrl(row.article_url),
      scroll_ratio: typeof row.scroll_ratio === 'number' ? row.scroll_ratio : 0,
      block_index: typeof row.block_index === 'number' ? row.block_index : 0,
      scroll_top: typeof row.scroll_top === 'number' ? row.scroll_top : 0,
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    })
  }
  return { ok: true, value: out }
}

export function parseDailyBriefings(raw: unknown): ParseResult<BackupDailyBriefingRow[]> {
  const out: BackupDailyBriefingRow[] = []
  if (raw === undefined) return { ok: true, value: out }
  if (!Array.isArray(raw)) return { ok: false, error: '备份中的 dailyBriefings 字段必须为数组' }
  for (const row of raw as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.date_key !== 'string' || typeof row.payload_json !== 'string') {
      return { ok: false, error: '备份中的 dailyBriefings 记录字段不完整' }
    }
    out.push({
      id: row.id,
      date_key: row.date_key,
      generated_at: typeof row.generated_at === 'string' ? row.generated_at : new Date().toISOString(),
      since_at: typeof row.since_at === 'string' ? row.since_at : null,
      payload_json: sanitizeBriefingPayloadJson(row.payload_json),
      ai_lead: typeof row.ai_lead === 'string' ? redactNullableSecretText(row.ai_lead) : null,
    })
  }
  return { ok: true, value: out }
}

export function parseSwarmRuns(raw: unknown): ParseResult<BackupSwarmRunRow[]> {
  const out: BackupSwarmRunRow[] = []
  if (raw === undefined) return { ok: true, value: out }
  if (!Array.isArray(raw)) return { ok: false, error: '备份中的 swarmRuns 字段必须为数组' }
  for (const row of raw as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.topic_id !== 'string' || typeof row.status !== 'string' || typeof row.started_at !== 'string') {
      return { ok: false, error: '备份中的 swarmRuns 记录字段不完整' }
    }
    out.push({
      id: row.id,
      topic_id: row.topic_id,
      provider_id: typeof row.provider_id === 'string' ? row.provider_id : '',
      provider_kind: typeof row.provider_kind === 'string' ? row.provider_kind : 'openai-compatible',
      model: typeof row.model === 'string' ? row.model : '',
      status: row.status,
      depth: typeof row.depth === 'string' ? row.depth : 'standard',
      parent_run_id: typeof row.parent_run_id === 'string' ? row.parent_run_id : null,
      shock_hour: typeof row.shock_hour === 'number' ? row.shock_hour : 0,
      token_budget: typeof row.token_budget === 'number' ? row.token_budget : 0,
      tokens_used: typeof row.tokens_used === 'number' ? row.tokens_used : 0,
      usage_estimated: row.usage_estimated ? 1 : 0,
      started_at: row.started_at,
      completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
      duration_ms: typeof row.duration_ms === 'number' ? row.duration_ms : null,
      payload_json: typeof row.payload_json === 'string' ? sanitizeSwarmPayloadJson(row.payload_json) : null,
      error_code: typeof row.error_code === 'string' ? row.error_code : null,
      error_message: typeof row.error_message === 'string' ? redactNullableSecretText(row.error_message) : null,
    })
  }
  return { ok: true, value: out }
}

export function parseSwarmInterviews(raw: unknown): ParseResult<BackupSwarmInterviewRow[]> {
  const out: BackupSwarmInterviewRow[] = []
  if (raw === undefined) return { ok: true, value: out }
  if (!Array.isArray(raw)) return { ok: false, error: '备份中的 swarmInterviews 字段必须为数组' }
  for (const row of raw as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.id !== 'string' ||
      typeof row.run_id !== 'string' ||
      typeof row.cohort_id !== 'string' ||
      typeof row.question !== 'string' ||
      typeof row.answer !== 'string'
    ) {
      return { ok: false, error: '备份中的 swarmInterviews 记录字段不完整' }
    }
    out.push({
      id: row.id,
      run_id: row.run_id,
      cohort_id: row.cohort_id,
      cluster_id: typeof row.cluster_id === 'string' ? row.cluster_id : '',
      question: redactNullableSecretText(row.question) ?? '',
      answer: redactNullableSecretText(row.answer) ?? '',
      cited_source_ids_json:
        typeof row.cited_source_ids_json === 'string'
          ? (redactNullableSecretText(row.cited_source_ids_json) ?? '[]')
          : '[]',
      tokens_used: typeof row.tokens_used === 'number' ? row.tokens_used : undefined,
      token_budget: typeof row.token_budget === 'number' ? row.token_budget : undefined,
      usage_estimated: row.usage_estimated === 1 ? 1 : 0,
      step_hour: typeof row.step_hour === 'number' ? row.step_hour : 0,
      model: typeof row.model === 'string' ? row.model : '',
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    })
  }
  return { ok: true, value: out }
}

export function parseDossiersBlock(raw: unknown): ParseResult<BackupDossiersBlock | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (!isPlainObject(raw)) return { ok: false, error: '备份中的 dossiers 字段格式无效' }
  if (!Array.isArray(raw.topicDossiers) || !Array.isArray(raw.dossierItems) || !Array.isArray(raw.dossierDrafts)) {
    return { ok: false, error: '备份中的 dossiers 缺少必要数组字段' }
  }
  const topicDossiers: BackupTopicDossierRow[] = []
  for (const row of raw.topicDossiers as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.title !== 'string') {
      return { ok: false, error: '备份中的 topicDossiers 记录字段不完整' }
    }
    topicDossiers.push({
      id: row.id,
      title: row.title,
      angle_note: typeof row.angle_note === 'string' ? (redactNullableSecretText(row.angle_note) ?? '') : '',
      target_platform: typeof row.target_platform === 'string' ? row.target_platform : 'wechat',
      status: typeof row.status === 'string' ? row.status : 'inbox',
      tags_json: typeof row.tags_json === 'string' ? row.tags_json : '[]',
      draft_markdown: typeof row.draft_markdown === 'string' ? (redactNullableSecretText(row.draft_markdown) ?? '') : '',
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    })
  }
  const dossierItems: BackupDossierItemRow[] = []
  for (const row of raw.dossierItems as unknown[]) {
    if (
      !isPlainObject(row) ||
      typeof row.id !== 'string' ||
      typeof row.dossier_id !== 'string' ||
      typeof row.item_kind !== 'string' ||
      typeof row.entity_id !== 'string'
    ) {
      return { ok: false, error: '备份中的 dossierItems 记录字段不完整' }
    }
    dossierItems.push({
      id: row.id,
      dossier_id: row.dossier_id,
      item_kind: row.item_kind,
      entity_id: row.entity_id,
      title: typeof row.title === 'string' ? row.title : '',
      url: typeof row.url === 'string' ? sanitizeBackupUrl(row.url) : null,
      excerpt: typeof row.excerpt === 'string' ? (redactNullableSecretText(row.excerpt) ?? '') : '',
      user_note: typeof row.user_note === 'string' ? (redactNullableSecretText(row.user_note) ?? '') : '',
      sort_order: typeof row.sort_order === 'number' ? row.sort_order : 0,
      added_at: typeof row.added_at === 'string' ? row.added_at : new Date().toISOString(),
    })
  }
  const dossierDrafts: BackupDossierDraftRow[] = []
  for (const row of raw.dossierDrafts as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.dossier_id !== 'string' || typeof row.mode !== 'string') {
      return { ok: false, error: '备份中的 dossierDrafts 记录字段不完整' }
    }
    dossierDrafts.push({
      id: row.id,
      dossier_id: row.dossier_id,
      mode: row.mode,
      target_platform: typeof row.target_platform === 'string' ? row.target_platform : 'wechat',
      provider_id: typeof row.provider_id === 'string' ? row.provider_id : '',
      provider_kind: typeof row.provider_kind === 'string' ? row.provider_kind : '',
      model: typeof row.model === 'string' ? row.model : '',
      status: typeof row.status === 'string' ? row.status : 'completed',
      token_budget: typeof row.token_budget === 'number' ? row.token_budget : 0,
      tokens_used: typeof row.tokens_used === 'number' ? row.tokens_used : 0,
      usage_estimated: Number(row.usage_estimated ?? 0) ? 1 : 0,
      payload_json: typeof row.payload_json === 'string' ? redactNullableSecretText(row.payload_json) : null,
      error_code: typeof row.error_code === 'string' ? row.error_code : null,
      error_message: typeof row.error_message === 'string' ? redactNullableSecretText(row.error_message) : null,
      started_at: typeof row.started_at === 'string' ? row.started_at : new Date().toISOString(),
      completed_at: typeof row.completed_at === 'string' ? row.completed_at : null,
      duration_ms: typeof row.duration_ms === 'number' ? row.duration_ms : null,
    })
  }
  return { ok: true, value: { topicDossiers, dossierItems, dossierDrafts } }
}

export function parseR20Block(raw: unknown): ParseResult<BackupR20Block | undefined> {
  if (raw === undefined) return { ok: true, value: undefined }
  if (!isPlainObject(raw)) return { ok: false, error: '备份中的 r20 字段格式无效' }
  if (
    !Array.isArray(raw.webWatchSources) ||
    !Array.isArray(raw.searchWatchFeeds) ||
    !Array.isArray(raw.copilotSessions) ||
    !Array.isArray(raw.copilotMessages)
  ) {
    return { ok: false, error: '备份中的 r20 缺少必要数组字段' }
  }
  const webWatchSources: BackupWebWatchSourceRow[] = []
  for (const row of raw.webWatchSources as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.page_url !== 'string') {
      return { ok: false, error: '备份中的 webWatchSources 记录字段不完整' }
    }
    webWatchSources.push({
      id: row.id,
      name: redactNullableSecretText(row.name) ?? '',
      page_url: sanitizeBackupUrl(row.page_url),
      item_selector: typeof row.item_selector === 'string' ? row.item_selector : '',
      title_selector: typeof row.title_selector === 'string' ? row.title_selector : '',
      link_selector: typeof row.link_selector === 'string' ? row.link_selector : '',
      summary_selector: typeof row.summary_selector === 'string' ? row.summary_selector : '',
      date_selector: typeof row.date_selector === 'string' ? row.date_selector : '',
      category: typeof row.category === 'string' ? row.category : 'hot',
      region: typeof row.region === 'string' ? row.region : 'cn',
      enabled: row.enabled === 0 || row.enabled === false ? 0 : 1,
      last_synced_at: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
      last_success_at: typeof row.last_success_at === 'string' ? row.last_success_at : null,
      last_error: typeof row.last_error === 'string' ? redactNullableSecretText(row.last_error) : null,
      consecutive_failures: Number(row.consecutive_failures ?? 0) || 0,
      cooldown_until: typeof row.cooldown_until === 'string' ? row.cooldown_until : null,
      item_count: Number(row.item_count ?? 0) || 0,
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    })
  }
  const searchWatchFeeds: BackupSearchWatchFeedRow[] = []
  for (const row of raw.searchWatchFeeds as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.name !== 'string' || typeof row.query !== 'string') {
      return { ok: false, error: '备份中的 searchWatchFeeds 记录字段不完整' }
    }
    searchWatchFeeds.push({
      id: row.id,
      name: redactNullableSecretText(row.name) ?? '',
      query: redactNullableSecretText(row.query) ?? '',
      exclude_terms_json: typeof row.exclude_terms_json === 'string' ? row.exclude_terms_json : '[]',
      provider: typeof row.provider === 'string' ? row.provider : 'bing-news-rss',
      custom_template_url: typeof row.custom_template_url === 'string' ? sanitizeBackupUrl(row.custom_template_url) : '',
      language: typeof row.language === 'string' ? row.language : 'zh-CN',
      freshness_days: Number(row.freshness_days ?? 7) || 7,
      category: typeof row.category === 'string' ? row.category : 'hot',
      region: typeof row.region === 'string' ? row.region : 'cn',
      enabled: row.enabled === 0 || row.enabled === false ? 0 : 1,
      daily_quota_limit: Number(row.daily_quota_limit ?? 20) || 20,
      daily_requests_used: Number(row.daily_requests_used ?? 0) || 0,
      quota_date: typeof row.quota_date === 'string' ? row.quota_date : '',
      last_synced_at: typeof row.last_synced_at === 'string' ? row.last_synced_at : null,
      last_success_at: typeof row.last_success_at === 'string' ? row.last_success_at : null,
      last_error: typeof row.last_error === 'string' ? redactNullableSecretText(row.last_error) : null,
      consecutive_failures: Number(row.consecutive_failures ?? 0) || 0,
      cooldown_until: typeof row.cooldown_until === 'string' ? row.cooldown_until : null,
      item_count: Number(row.item_count ?? 0) || 0,
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    })
  }
  const copilotSessions: BackupCopilotSessionRow[] = []
  for (const row of raw.copilotSessions as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.title !== 'string') {
      return { ok: false, error: '备份中的 copilotSessions 记录字段不完整' }
    }
    copilotSessions.push({
      id: row.id,
      title: redactNullableSecretText(row.title) ?? '',
      scope_kind: typeof row.scope_kind === 'string' ? row.scope_kind : 'query',
      scope_entity_id: typeof row.scope_entity_id === 'string' ? row.scope_entity_id : null,
      scope_url: typeof row.scope_url === 'string' ? sanitizeBackupUrl(row.scope_url) : null,
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : new Date().toISOString(),
    })
  }
  const copilotMessages: BackupCopilotMessageRow[] = []
  for (const row of raw.copilotMessages as unknown[]) {
    if (!isPlainObject(row) || typeof row.id !== 'string' || typeof row.session_id !== 'string') {
      return { ok: false, error: '备份中的 copilotMessages 记录字段不完整' }
    }
    const rawStatus = typeof row.status === 'string' ? row.status : 'completed'
    // 导入时残留 running 一律归一化为 aborted，避免导入后永远显示“生成中”。
    const safeStatus = rawStatus === 'running' ? 'aborted' : rawStatus
    copilotMessages.push({
      id: row.id,
      session_id: row.session_id,
      role: typeof row.role === 'string' ? row.role : 'assistant',
      mode: typeof row.mode === 'string' ? row.mode : 'local_evidence',
      content: typeof row.content === 'string' ? (redactNullableSecretText(row.content) ?? '') : '',
      citations_json: typeof row.citations_json === 'string' ? (redactNullableSecretText(row.citations_json) ?? '[]') : '[]',
      provider_id: typeof row.provider_id === 'string' ? row.provider_id : '',
      model: typeof row.model === 'string' ? row.model : '',
      status: safeStatus,
      token_budget: Number(row.token_budget ?? 0) || 0,
      tokens_used: Number(row.tokens_used ?? 0) || 0,
      usage_estimated: Number(row.usage_estimated ?? 0) ? 1 : 0,
      error_code: typeof row.error_code === 'string' ? row.error_code : (safeStatus === 'aborted' && rawStatus === 'running' ? 'aborted' : null),
      error_message: typeof row.error_message === 'string' ? redactNullableSecretText(row.error_message) : null,
      created_at: typeof row.created_at === 'string' ? row.created_at : new Date().toISOString(),
    })
  }
  return { ok: true, value: { webWatchSources, searchWatchFeeds, copilotSessions, copilotMessages } }
}

/* ------------------------------------------------------------------ */
/* 恢复：R8 高亮/进度/晨报、R10 推演、R19 选题单、R20 监测/副驾驶        */
/* ------------------------------------------------------------------ */

export function restoreR8Tables(db: DatabaseSync, backup: GlassNewsBackupV4): void {
  db.exec('DELETE FROM article_highlights')
  const hlCols = new Set(
    (db.prepare('PRAGMA table_info(article_highlights)').all() as Array<{ name?: unknown }>).map((c) => String(c.name ?? '')),
  )
  const hasReviewCols = hlCols.has('review_count')
  const insertHighlight = db.prepare(
    hasReviewCols
      ? `INSERT OR REPLACE INTO article_highlights (
          id, article_url, normalized_url, article_title, platform, source_label,
          block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
          color, note, category, review_count, last_reviewed_at, next_review_at, review_muted, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      : `INSERT OR REPLACE INTO article_highlights (
          id, article_url, normalized_url, article_title, platform, source_label,
          block_index, start_offset, end_offset, quote_text, prefix_text, suffix_text,
          color, note, category, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const hl of backup.data.articleHighlights) {
    if (!hl.id.trim()) continue
    if (hasReviewCols) {
      insertHighlight.run(
        hl.id,
        hl.article_url,
        hl.normalized_url,
        hl.article_title,
        hl.platform,
        hl.source_label,
        hl.block_index,
        hl.start_offset,
        hl.end_offset,
        hl.quote_text,
        hl.prefix_text,
        hl.suffix_text,
        hl.color,
        hl.note,
        hl.category ?? 'quote',
        Math.max(0, Math.floor(Number(hl.review_count ?? 0) || 0)),
        hl.last_reviewed_at ?? null,
        hl.next_review_at ?? null,
        hl.review_muted ? 1 : 0,
        hl.created_at,
        hl.updated_at,
      )
    } else {
      insertHighlight.run(
        hl.id,
        hl.article_url,
        hl.normalized_url,
        hl.article_title,
        hl.platform,
        hl.source_label,
        hl.block_index,
        hl.start_offset,
        hl.end_offset,
        hl.quote_text,
        hl.prefix_text,
        hl.suffix_text,
        hl.color,
        hl.note,
        hl.category ?? 'quote',
        hl.created_at,
        hl.updated_at,
      )
    }
  }

  db.exec('DELETE FROM reading_progress')
  const insertProgress = db.prepare(
    `INSERT OR REPLACE INTO reading_progress (
      normalized_url, article_url, scroll_ratio, block_index, scroll_top, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?)`,
  )
  for (const prog of backup.data.readingProgress) {
    if (!prog.normalized_url.trim()) continue
    insertProgress.run(
      prog.normalized_url,
      prog.article_url,
      prog.scroll_ratio,
      prog.block_index,
      prog.scroll_top,
      prog.updated_at,
    )
  }

  db.exec('DELETE FROM daily_briefings')
  const insertBriefing = db.prepare(
    `INSERT OR REPLACE INTO daily_briefings (
      id, date_key, generated_at, since_at, payload_json, ai_lead
    ) VALUES (?, ?, ?, ?, ?, ?)`,
  )
  for (const briefing of backup.data.dailyBriefings) {
    if (!briefing.id.trim() || !briefing.date_key.trim()) continue
    insertBriefing.run(
      briefing.id,
      briefing.date_key,
      briefing.generated_at,
      briefing.since_at,
      briefing.payload_json,
      briefing.ai_lead,
    )
  }
}

export function restoreSwarmRuns(db: DatabaseSync, backup: GlassNewsBackupV4): void {
  const hasTopicStmt = db.prepare('SELECT 1 FROM topics WHERE id = ?')
  db.exec('DELETE FROM swarm_interviews')
  db.exec('DELETE FROM swarm_runs')
  const insertSwarmRun = db.prepare(
    `INSERT INTO swarm_runs (
      id, topic_id, provider_id, provider_kind, model, status, depth, parent_run_id,
      shock_hour, token_budget, tokens_used, usage_estimated, started_at, completed_at,
      duration_ms, payload_json, error_code, error_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const insertStubSwarmTopic = db.prepare(
    `INSERT INTO topics (
      id, headline, neutral_summary, domain_theme, tags_json,
      heat_index, temperature_gap_score, temperature_gap_label, sparkline_json,
      has_debate, has_swarm, updated_at
    ) VALUES (?, ?, '', 'general', '[]', 0, 0, 'balanced', '[]', 0, 1, ?)`,
  )
  const restoredSwarmIds = new Set<string>()
  for (const run of backup.data.swarmRuns) {
    if (!run.id.trim()) continue
    if (!hasTopicStmt.get(run.topic_id)) {
      insertStubSwarmTopic.run(run.topic_id, `历史推演议题 ${run.topic_id}`, run.started_at)
    }
    insertSwarmRun.run(
      run.id,
      run.topic_id,
      run.provider_id,
      run.provider_kind,
      run.model,
      run.status,
      run.depth,
      run.parent_run_id && restoredSwarmIds.has(run.parent_run_id) ? run.parent_run_id : null,
      run.shock_hour,
      run.token_budget,
      run.tokens_used,
      run.usage_estimated,
      run.started_at,
      run.completed_at,
      run.duration_ms,
      run.payload_json,
      run.error_code,
      run.error_message,
    )
    restoredSwarmIds.add(run.id)
  }
  const insertSwarmInterview = db.prepare(
    `INSERT OR REPLACE INTO swarm_interviews (
      id, run_id, cohort_id, cluster_id, question, answer, cited_source_ids_json,
      step_hour, model, created_at, tokens_used, usage_estimated, token_budget
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const interview of backup.data.swarmInterviews) {
    if (!interview.id.trim() || !restoredSwarmIds.has(interview.run_id)) continue
    insertSwarmInterview.run(
      interview.id,
      interview.run_id,
      interview.cohort_id,
      interview.cluster_id,
      interview.question,
      interview.answer,
      interview.cited_source_ids_json,
      interview.step_hour,
      interview.model,
      interview.created_at,
      interview.tokens_used ?? null,
      interview.usage_estimated ?? null,
      interview.token_budget ?? null,
    )
  }
  // R11：恢复后统一按恢复出的 swarm_runs 重算 topics.has_swarm（含清掉旧标记）。
  db.exec(`
    UPDATE topics SET has_swarm = CASE
      WHEN EXISTS (
        SELECT 1 FROM swarm_runs run
        WHERE run.topic_id = topics.id
          AND (run.status IN ('completed', 'aborted')
               OR (run.status = 'failed' AND run.payload_json IS NOT NULL AND run.payload_json <> ''))
      ) THEN 1 ELSE 0 END
  `)
}

export function restoreDossiers(db: DatabaseSync, backup: GlassNewsBackupV4): void {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'topic_dossiers'").get()) return
  db.exec('DELETE FROM dossier_drafts; DELETE FROM dossier_items; DELETE FROM topic_dossiers')
  if (!backup.data.dossiers) return
  const insertDossier = db.prepare(
    `INSERT INTO topic_dossiers (
      id, title, angle_note, target_platform, status, tags_json, draft_markdown, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  const restoredDossierIds = new Set<string>()
  for (const d of backup.data.dossiers.topicDossiers) {
    if (!d.id.trim()) continue
    insertDossier.run(
      d.id,
      d.title,
      d.angle_note,
      d.target_platform,
      d.status,
      d.tags_json,
      d.draft_markdown,
      d.created_at,
      d.updated_at,
    )
    restoredDossierIds.add(d.id)
  }
  const insertDossierItem = db.prepare(
    `INSERT OR IGNORE INTO dossier_items (
      id, dossier_id, item_kind, entity_id, title, url, excerpt, user_note, sort_order, added_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const item of backup.data.dossiers.dossierItems) {
    if (!item.id.trim() || !restoredDossierIds.has(item.dossier_id)) continue
    insertDossierItem.run(
      item.id,
      item.dossier_id,
      item.item_kind,
      item.entity_id,
      item.title,
      item.url,
      item.excerpt,
      item.user_note,
      item.sort_order,
      item.added_at,
    )
  }
  const insertDossierDraft = db.prepare(
    `INSERT OR REPLACE INTO dossier_drafts (
      id, dossier_id, mode, target_platform, provider_id, provider_kind, model, status,
      token_budget, tokens_used, usage_estimated, payload_json, error_code, error_message,
      started_at, completed_at, duration_ms
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const dr of backup.data.dossiers.dossierDrafts) {
    if (!dr.id.trim() || !restoredDossierIds.has(dr.dossier_id)) continue
    const safeStatus = dr.status === 'running' ? 'aborted' : dr.status
    insertDossierDraft.run(
      dr.id,
      dr.dossier_id,
      dr.mode,
      dr.target_platform,
      dr.provider_id,
      dr.provider_kind,
      dr.model,
      safeStatus,
      dr.token_budget,
      dr.tokens_used,
      dr.usage_estimated,
      dr.payload_json,
      dr.error_code,
      dr.error_message,
      dr.started_at,
      dr.completed_at,
      dr.duration_ms,
    )
  }
}

export function restoreR20Block(db: DatabaseSync, backup: GlassNewsBackupV4): void {
  if (
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'web_watch_sources'").get() ||
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'search_watch_feeds'").get() ||
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'copilot_sessions'").get() ||
    !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'copilot_messages'").get()
  ) {
    return
  }
  db.exec('DELETE FROM copilot_messages; DELETE FROM copilot_sessions; DELETE FROM search_watch_feeds; DELETE FROM web_watch_sources')
  if (!backup.data.r20) return
  const insertWebWatch = db.prepare(
    `INSERT OR IGNORE INTO web_watch_sources (
      id, name, page_url, item_selector, title_selector, link_selector, summary_selector, date_selector,
      category, region, enabled, last_synced_at, last_success_at, last_error, consecutive_failures,
      cooldown_until, item_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const w of backup.data.r20.webWatchSources) {
    if (!w.id.trim() || !w.page_url.trim()) continue
    insertWebWatch.run(
      w.id, w.name, w.page_url, w.item_selector, w.title_selector, w.link_selector, w.summary_selector,
      w.date_selector, w.category, w.region, w.enabled, w.last_synced_at, w.last_success_at, w.last_error,
      w.consecutive_failures, w.cooldown_until, w.item_count, w.created_at, w.updated_at,
    )
  }
  const insertSearchWatch = db.prepare(
    `INSERT OR IGNORE INTO search_watch_feeds (
      id, name, query, exclude_terms_json, provider, custom_template_url, language, freshness_days,
      category, region, enabled, daily_quota_limit, daily_requests_used, quota_date, last_synced_at,
      last_success_at, last_error, consecutive_failures, cooldown_until, item_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const s of backup.data.r20.searchWatchFeeds) {
    if (!s.id.trim()) continue
    insertSearchWatch.run(
      s.id, s.name, s.query, s.exclude_terms_json, s.provider, s.custom_template_url, s.language,
      s.freshness_days, s.category, s.region, s.enabled, s.daily_quota_limit, s.daily_requests_used,
      s.quota_date, s.last_synced_at, s.last_success_at, s.last_error, s.consecutive_failures,
      s.cooldown_until, s.item_count, s.created_at, s.updated_at,
    )
  }
  const restoredSessionIds = new Set<string>()
  const insertSession = db.prepare(
    `INSERT OR IGNORE INTO copilot_sessions (id, title, scope_kind, scope_entity_id, scope_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const s of backup.data.r20.copilotSessions) {
    if (!s.id.trim()) continue
    insertSession.run(s.id, s.title, s.scope_kind, s.scope_entity_id, s.scope_url, s.created_at, s.updated_at)
    restoredSessionIds.add(s.id)
  }
  const insertMessage = db.prepare(
    `INSERT OR REPLACE INTO copilot_messages (
      id, session_id, role, mode, content, citations_json, provider_id, model, status,
      token_budget, tokens_used, usage_estimated, error_code, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  for (const m of backup.data.r20.copilotMessages) {
    if (!m.id.trim() || !restoredSessionIds.has(m.session_id)) continue
    insertMessage.run(
      m.id, m.session_id, m.role, m.mode, m.content, m.citations_json, m.provider_id, m.model,
      m.status === 'running' ? 'aborted' : m.status, m.token_budget, m.tokens_used, m.usage_estimated,
      m.error_code, m.error_message, m.created_at,
    )
  }
}
