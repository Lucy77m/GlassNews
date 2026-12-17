import { app, ipcMain } from 'electron'
import { randomBytes } from 'node:crypto'
import { basename, isAbsolute } from 'node:path'
import { AGENT_TOKEN_CREDENTIAL_KEY, DEFAULT_AGENT_PORT, type AgentApiSettings, type AgentApiStatus, type AgentClientKind } from '../../src/contracts/agent'
import { markReadItems, markUnreadItems } from '../backend/read-state'
import { refreshPendingIndex } from '../backend/search-index'
import { resolveStoredSwarmProvider } from '../backend/swarm-provider'
import { runBackendDebate, runSwarm, syncBackendAll } from '../backend-service'
import { buildSyncAllOptionsFromSettings } from '../background-sync'
import { readDecryptedCredential, readStoredSettings, readSyncPassphrase, readWebdavSyncSecret, readWebhookSecret, saveCredential, writeStoredSettings } from '../settings-service'
import { getDatabase } from '../backend/database'
import { addDossierItem, buildDossierPacket, createDossier, getDossier, updateDossier } from '../backend/dossier-store'
import { buildCreatorBrief, buildResearchBrief } from '../../src/lib/creator-briefs'
import { exportMarkdownToVault, type VaultExportConfig } from '../vault-export-service'
import { createSearchWatchFeed, getSearchWatchFeed, updateSearchWatchFeed } from '../backend/search-watch-engine'
import { isSearchWatchProviderId, type SearchWatchFeedInput } from '../../src/contracts/r20'
import type { DossierPlatform, DossierStatus } from '../../src/contracts/dossier'
import type { BroadsheetHtmlRequest } from '../../src/contracts/r21'
import { sanitizeLocalSyncSettings } from '../../src/contracts/r21-settings'
import { buildBroadsheetHtml, saveBroadsheetHtmlToVault } from '../backend/broadsheet-html-exporter'
import { isExportDeepLinkEnabled } from '../deep-link-format'
import { syncLocalFolderSync, syncLocalWebdav } from '../backend/local-sync-engine'
import { readStoredWorkspace, writeStoredWorkspace } from '../workspace-service'
import { GlassNewsCoreService, type DesktopToolAction, type ToolEnvelope } from '../mcp/core-service'
import { startLoopbackAgentServer, type LoopbackServerHandle } from '../mcp/loopback-server'
import { createAgentWebhookPushController } from '../mcp/webhook-push'
import type { MainIpcContext } from './types'

type JsonRecord = Record<string, unknown>

function asRecord(value: unknown): JsonRecord {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : {}
}

function fail(code: string, message: string): ToolEnvelope {
  return { ok: false, error: { code, message } }
}

function sanitizeAgentPatch(raw: unknown): AgentApiSettings {
  const rec = asRecord(raw)
  const patch: AgentApiSettings = {}
  if (typeof rec.enabled === 'boolean') patch.enabled = rec.enabled
  if (typeof rec.allowWrites === 'boolean') patch.allowWrites = rec.allowWrites
  if (typeof rec.allowAiExecution === 'boolean') patch.allowAiExecution = rec.allowAiExecution
  if (typeof rec.allowWebhookPush === 'boolean') patch.allowWebhookPush = rec.allowWebhookPush
  if (rec.port !== undefined) {
    const port = Number(rec.port)
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error('端口必须是 1024-65535 之间的整数')
    }
    patch.port = port
  }
  return patch
}

function readNormalizedAgentSettings(rawSettings: unknown): Required<AgentApiSettings> {
  const raw = asRecord(asRecord(rawSettings).agentApi)
  const port = Number(raw.port)
  return {
    enabled: raw.enabled === true,
    port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_AGENT_PORT,
    allowWrites: raw.allowWrites === true,
    allowAiExecution: raw.allowAiExecution === true,
    allowWebhookPush: raw.allowWebhookPush === true,
  }
}

function writeAgentPatchToSettings(patch: AgentApiSettings): void {
  const raw = readStoredSettings()
  const root = asRecord(raw)
  const current = readNormalizedAgentSettings(raw)
  const nextAgent = { ...current, ...patch }
  void writeStoredSettings({ ...root, agentApi: nextAgent })
}

function resolveModelProvider(settings: unknown, explicitProviderId: unknown, slotKey: 'fastDebateModel' | 'swarmAgentModel') {
  const byok = asRecord(asRecord(settings).byok)
  const slots = asRecord(byok.slots)
  const slot = asRecord(slots[slotKey])
  const providerId = typeof explicitProviderId === 'string' && explicitProviderId.trim()
    ? explicitProviderId.trim()
    : typeof slot.providerId === 'string' ? slot.providerId.trim() : ''
  const modelFromSlot = typeof slot.model === 'string' ? slot.model.trim() : ''
  if (!providerId) return null
  const stored = resolveStoredSwarmProvider(settings, providerId)
  if (!stored) return null
  const providers = Array.isArray(byok.providers) ? byok.providers : []
  let model = modelFromSlot
  let name = providerId
  for (const entry of providers) {
    const provider = asRecord(entry)
    if (String(provider.id ?? '') !== providerId) continue
    if (!model && Array.isArray(provider.models)) {
      const first = provider.models.find((item): item is string => typeof item === 'string' && Boolean(item.trim()))
      model = first?.trim() ?? ''
    }
    if (typeof provider.name === 'string' && provider.name.trim()) name = provider.name.trim()
    break
  }
  if (!model) return null
  return { id: stored.id, name, kind: stored.kind, baseUrl: stored.baseUrl, model }
}

function toggleBookmark(args: JsonRecord): ToolEnvelope {
  const url = typeof args.url === 'string' ? args.url.trim() : ''
  if (!/^https?:\/\//i.test(url)) return fail('INVALID_ARGUMENT', 'url 必须是 http/https 地址')
  const now = new Date().toISOString()
  const current = asRecord(readStoredWorkspace())
  const saved = Array.isArray(current.savedArticles) ? [...current.savedArticles] : []
  const existingIndex = saved.findIndex((entry) => asRecord(entry).url === url)
  let bookmarked = false
  if (existingIndex >= 0) {
    saved.splice(existingIndex, 1)
  } else {
    const title = typeof args.title === 'string' && args.title.trim() ? args.title.trim().slice(0, 300) : url
    const note = typeof args.note === 'string' ? args.note.trim().slice(0, 1000) : undefined
    saved.unshift({
      id: `saved_${randomBytes(6).toString('hex')}`,
      url,
      title,
      excerpt: title,
      platform: 'rss',
      publishedAt: now,
      savedAt: now,
      ...(note ? { note } : {}),
    })
    bookmarked = true
  }
  const next = { ...current, version: 1, updatedAt: now, savedArticles: saved }
  writeStoredWorkspace(next)
  return { ok: true, data: { url, bookmarked, savedCount: saved.length } }
}

function updateKeywordFilters(args: JsonRecord): ToolEnvelope {
  const raw = readStoredSettings()
  const root = asRecord(raw)
  const sources = { ...asRecord(root.sources) }
  const cleanList = (value: unknown): string[] | undefined => {
    if (!Array.isArray(value)) return undefined
    return Array.from(new Set(value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim().slice(0, 60))
      .filter(Boolean))).slice(0, 100)
  }
  const muted = cleanList(args.mutedKeywords)
  const boost = cleanList(args.boostKeywords)
  if (muted) sources.mutedKeywords = muted
  if (boost) sources.boostKeywords = boost
  void writeStoredSettings({ ...root, sources })
  return { ok: true, data: { mutedKeywords: sources.mutedKeywords ?? [], boostKeywords: sources.boostKeywords ?? [] } }
}

function manageRssFeed(args: JsonRecord): ToolEnvelope {
  const action = typeof args.action === 'string' ? args.action : ''
  const url = typeof args.url === 'string' ? args.url.trim() : ''
  if (!['add', 'remove', 'enable', 'disable'].includes(action)) return fail('INVALID_ARGUMENT', 'action 必须是 add/remove/enable/disable')
  if (!/^https?:\/\//i.test(url)) return fail('INVALID_ARGUMENT', 'url 必须是合法 http/https 地址')
  const raw = readStoredSettings()
  const root = asRecord(raw)
  const sources = { ...asRecord(root.sources) }
  const existing = Array.isArray(sources.customRssUrls) ? sources.customRssUrls.filter((item): item is string => typeof item === 'string') : []
  const disabled = new Set(Array.isArray(sources.disabledCustomRssUrls) ? sources.disabledCustomRssUrls.filter((item): item is string => typeof item === 'string') : [])
  let nextUrls = existing
  if (action === 'add') {
    if (!existing.includes(url)) nextUrls = [...existing, url]
    disabled.delete(url)
  } else if (action === 'remove') {
    nextUrls = existing.filter((item) => item !== url)
    disabled.delete(url)
  } else if (action === 'enable') {
    if (!existing.includes(url)) nextUrls = [...existing, url]
    disabled.delete(url)
  } else {
    if (!existing.includes(url)) nextUrls = [...existing, url]
    disabled.add(url)
  }
  sources.customRssUrls = nextUrls
  const nextUrlSet = new Set(nextUrls)
  sources.disabledCustomRssUrls = Array.from(disabled).filter((item) => nextUrlSet.has(item))
  void writeStoredSettings({ ...root, sources })
  return { ok: true, data: { action, url, customRssUrls: nextUrls, disabledCustomRssUrls: sources.disabledCustomRssUrls, enabled: !disabled.has(url) } }
}

function saveSearchWatchFeed(args: JsonRecord): ToolEnvelope {
  for (const key of Object.keys(args)) {
    if (/(api[-_]?key|secret|token|password|credential|authorization)/i.test(key)) {
      return fail('INVALID_ARGUMENT', 'save_search_watch 不接受任何 API Key、令牌或凭据字段。')
    }
  }
  const feedId = typeof args.feedId === 'string' ? args.feedId.trim().slice(0, 120) : ''
  const name = typeof args.name === 'string' ? args.name.trim().slice(0, 80) : ''
  const query = typeof args.query === 'string' ? args.query.trim().slice(0, 200) : ''
  const patch: SearchWatchFeedInput = { name, query }
  if (args.provider !== undefined) {
    if (!isSearchWatchProviderId(args.provider)) return fail('INVALID_ARGUMENT', 'provider 不受支持')
    patch.provider = args.provider
  }
  if (typeof args.customTemplateUrl === 'string') patch.customTemplateUrl = args.customTemplateUrl.trim().slice(0, 512)
  if (Array.isArray(args.excludeTerms)) {
    patch.excludeTerms = args.excludeTerms
      .filter((term): term is string => typeof term === 'string')
      .map((term) => term.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 20)
  }
  if (typeof args.language === 'string') patch.language = args.language.trim().slice(0, 16)
  if (typeof args.freshnessDays === 'number' && Number.isFinite(args.freshnessDays)) patch.freshnessDays = args.freshnessDays
  if (typeof args.category === 'string') patch.category = args.category as SearchWatchFeedInput['category']
  if (args.region === 'cn' || args.region === 'global') patch.region = args.region
  if (typeof args.enabled === 'boolean') patch.enabled = args.enabled
  if (typeof args.dailyQuotaLimit === 'number' && Number.isFinite(args.dailyQuotaLimit)) {
    patch.dailyQuotaLimit = args.dailyQuotaLimit
  }
  const db = getDatabase()
  if (feedId) {
    const existing = getSearchWatchFeed(db, feedId)
    if (!existing) return fail('NOT_FOUND', `未找到搜索追踪源：${feedId}`)
    if (!name) patch.name = existing.name
    if (!query) patch.query = existing.query
    const result = updateSearchWatchFeed(db, feedId, patch)
    if (!result.ok) return fail('INVALID_ARGUMENT', result.error)
    return { ok: true, data: { feed: result.feed, created: false } }
  }
  if (!name) return fail('INVALID_ARGUMENT', '创建搜索追踪源时 name 必填')
  if (!query) return fail('INVALID_ARGUMENT', '创建搜索追踪源时 query 必填')
  const result = createSearchWatchFeed(db, patch)
  if (!result.ok) return fail('INVALID_ARGUMENT', result.error)
  return { ok: true, data: { feed: result.feed, created: true } }
}

function createDesktopActions(): Partial<Record<string, DesktopToolAction>> {
  const webhookPush = createAgentWebhookPushController({
    getSettings: () => asRecord(readStoredSettings()),
    readSecret: readWebhookSecret,
  })
  return {
    async send_webhook_digest(args) {
      return webhookPush.push(args)
    },
    async trigger_sync(args) {
      const raw = asRecord(readStoredSettings())
      const sources = asRecord(raw.sources)
      const networkMode = args.networkMode === 'global' || args.networkMode === 'cn-direct' ? args.networkMode : sources.networkMode
      const result = await syncBackendAll(buildSyncAllOptionsFromSettings({ sources: { ...sources, networkMode } }))
      try { refreshPendingIndex() } catch { /* ignore index refresh */ }
      return { ok: true, data: { ...result } }
    },
    async set_read_state(args) {
      const keys = Array.isArray(args.keys) ? args.keys.filter((item): item is string => typeof item === 'string' && Boolean(item.trim())) : []
      if (keys.length === 0) return fail('INVALID_ARGUMENT', 'keys 不能为空')
      const read = args.read !== false
      const updated = read ? markReadItems(keys) : markUnreadItems(keys)
      return { ok: true, data: { read, requested: keys.length, updated: updated.length } }
    },
    async toggle_bookmark(args) {
      return toggleBookmark(args)
    },
    async manage_rss_feed(args) {
      return manageRssFeed(args)
    },
    async update_keyword_filters(args) {
      return updateKeywordFilters(args)
    },
    async run_debate(args) {
      const topicId = typeof args.topicId === 'string' ? args.topicId.trim() : ''
      if (!topicId) return fail('INVALID_ARGUMENT', 'topicId 必填')
      const settings = readStoredSettings()
      const provider = resolveModelProvider(settings, args.providerId, 'fastDebateModel')
      if (!provider) return fail('MODEL_REQUIRED', '未配置可用的研判模型（需先在「设置 → 模型配置」启用服务商并选择研判模型）。')
      const maxRounds = (asRecord(asRecord(settings).byok).debateMaxRounds === 3 ? 3 : 2) as 2 | 3
      const result = await runBackendDebate({
        clusterId: topicId, providerId: provider.id, baseUrl: provider.baseUrl, kind: provider.kind, model: provider.model, maxRounds,
      })
      return result.ok
        ? { ok: true, data: { ...result, disclaimer: 'AI 研判为可选增强内容，事实论断请回溯 citedSourceIds 与原文链接。' } }
        : fail(result.errorCode ?? 'AI_FAILED', result.error ?? '多方研判失败')
    },
    async run_swarm(args) {
      const topicId = typeof args.topicId === 'string' ? args.topicId.trim() : ''
      if (!topicId) return fail('INVALID_ARGUMENT', 'topicId 必填')
      const settings = readStoredSettings()
      const provider = resolveModelProvider(settings, args.providerId, 'swarmAgentModel')
      if (!provider) return fail('MODEL_REQUIRED', '未配置可用的推演模型（需先在「设置 → 模型配置」启用服务商并选择推演模型）。')
      const depth = args.depth === 'quick' || args.depth === 'deep' || args.depth === 'standard' ? args.depth : 'standard'
      const result = await runSwarm({
        clusterId: topicId, providerId: provider.id, baseUrl: provider.baseUrl, kind: provider.kind, model: provider.model, depth,
      })
      return result.ok
        ? { ok: true, data: { ...result, disclaimer: '模拟推演 · 非真实发言；不构成事实预测或投资建议。' } }
        : fail(result.errorCode ?? 'AI_FAILED', result.error ?? '趋势推演失败')
    },
    async save_dossier(args) {
      const db = getDatabase()
      const dossierId = typeof args.dossierId === 'string' ? args.dossierId.trim() : ''
      const title = typeof args.title === 'string' ? args.title.trim() : ''
      const angleNote = typeof args.angleNote === 'string' ? args.angleNote : undefined
      const targetPlatform = args.targetPlatform === 'wechat' || args.targetPlatform === 'bilibili' || args.targetPlatform === 'xiaohongshu' || args.targetPlatform === 'research'
        ? (args.targetPlatform as DossierPlatform)
        : undefined
      const status = args.status === 'inbox' || args.status === 'researching' || args.status === 'drafting' || args.status === 'published'
        ? (args.status as DossierStatus)
        : undefined
      const tags = Array.isArray(args.tags) ? args.tags.filter((t): t is string => typeof t === 'string') : undefined
      const draftMarkdown = typeof args.draftMarkdown === 'string' ? args.draftMarkdown : undefined
      const addTopicIds = Array.isArray(args.addTopicIds)
        ? args.addTopicIds.filter((t): t is string => typeof t === 'string' && Boolean(t.trim())).map((t) => t.trim())
        : []

      let saved = dossierId ? getDossier(db, dossierId) : null
      if (dossierId && !saved) {
        return fail('NOT_FOUND', `未找到选题单：${dossierId}`)
      }
      if (!saved) {
        if (!title) return fail('INVALID_ARGUMENT', '创建新选题单时 title 必填')
        saved = createDossier(db, { title, angleNote, targetPlatform, status, tags })
        if (draftMarkdown !== undefined) {
          saved = updateDossier(db, saved.id, { draftMarkdown }) ?? saved
        }
      } else {
        saved = updateDossier(db, saved.id, {
          ...(title ? { title } : {}),
          ...(angleNote !== undefined ? { angleNote } : {}),
          ...(targetPlatform ? { targetPlatform } : {}),
          ...(status ? { status } : {}),
          ...(tags ? { tags } : {}),
          ...(draftMarkdown !== undefined ? { draftMarkdown } : {}),
        }) ?? saved
      }
      const topicLookupStmt = db.prepare('SELECT headline, neutral_summary FROM topics WHERE id = ?')
      for (const topicId of addTopicIds) {
        const row = topicLookupStmt.get(topicId) as { headline?: string; neutral_summary?: string } | undefined
        const resolvedTitle = typeof row?.headline === 'string' && row.headline.trim() ? row.headline.trim() : topicId
        const resolvedExcerpt = typeof row?.neutral_summary === 'string' ? row.neutral_summary.trim() : ''
        addDossierItem(db, saved.id, {
          itemKind: 'topic',
          entityId: topicId,
          title: resolvedTitle,
          excerpt: resolvedExcerpt,
        })
      }
      return { ok: true, data: { dossier: saved, addedTopics: addTopicIds.length } }
    },
    async export_dossier_to_vault(args) {
      const dossierId = typeof args.dossierId === 'string' ? args.dossierId.trim() : ''
      if (!dossierId) return fail('INVALID_ARGUMENT', 'dossierId 必填')
      const db = getDatabase()
      const packet = buildDossierPacket(db, dossierId)
      if (!packet) return fail('NOT_FOUND', `未找到选题单：${dossierId}`)
      const stored = asRecord(readStoredSettings())
      const storedVault = asRecord(stored.vault) as Partial<VaultExportConfig>
      const vaultConfig: VaultExportConfig = {
        directory: '',
        layout: 'subfolders',
        articlesDir: 'Articles',
        briefingsDir: 'Briefings',
        topicsDir: 'Topics',
        dossiersDir: 'Dossiers',
        conflictPolicy: 'update-owned',
        includeBodyInExport: false,
        includeTranslationInExport: false,
        ...storedVault,
        includeDeepLink: isExportDeepLinkEnabled(stored) && storedVault.includeDeepLink !== false,
      }
      if (!vaultConfig.directory || !vaultConfig.directory.trim()) {
        return fail('INVALID_ARGUMENT', '尚未在桌面端「设置 → 阅读与导出」绑定本地笔记库目录。')
      }
      const rawPlatform = typeof args.platform === 'string' ? args.platform : 'research'
      const platform: DossierPlatform = rawPlatform === 'wechat' || rawPlatform === 'bilibili' || rawPlatform === 'xiaohongshu' || rawPlatform === 'research'
        ? rawPlatform
        : 'research'
      const body = platform === 'research'
        ? buildResearchBrief(packet)
        : buildCreatorBrief(packet, platform, 'markdown').content
      const frontmatter = [
        '---',
        `glassnews_id: "dossier:${packet.dossier.id}"`,
        `title: "${packet.dossier.title.replace(/"/g, '\\"')}"`,
        `status: "${packet.dossier.status}"`,
        `target_platform: "${packet.dossier.targetPlatform}"`,
        `updated_at: "${packet.dossier.updatedAt}"`,
        '---',
        '',
      ].join('\n')
      const exported = exportMarkdownToVault(
        {
          kind: 'dossier',
          glassnewsId: `dossier:${packet.dossier.id}`,
          title: packet.dossier.title,
          markdown: `${frontmatter}${body}`,
          suggestedFilename: packet.dossier.title,
        },
        vaultConfig,
      )
      if (!exported.ok) {
        return fail('DESKTOP_ACTION_FAILED', exported.error ?? '导出选题单到本地笔记库失败')
      }
      return { ok: true, data: { dossierId: packet.dossier.id, platform, relativePath: exported.relativePath, action: exported.action } }
    },
    async save_search_watch(args) {
      return saveSearchWatchFeed(args)
    },
    async export_briefing_html(args) {
      const db = getDatabase()
      const kind = args.kind === 'weekly' || args.kind === 'article' ? args.kind : 'daily'
      const request: BroadsheetHtmlRequest = {
        kind,
        ...(typeof args.dateKey === 'string' && args.dateKey ? { dateKey: args.dateKey } : {}),
        ...(typeof args.weekKey === 'string' && args.weekKey ? { weekKey: args.weekKey } : {}),
        ...(typeof args.topicId === 'string' && args.topicId ? { topicId: args.topicId } : {}),
        ...(typeof args.articleUrl === 'string' && args.articleUrl ? { articleUrl: args.articleUrl } : {}),
        ...(typeof args.paperTheme === 'string' ? { paperTheme: args.paperTheme as BroadsheetHtmlRequest['paperTheme'] } : {}),
        ...(typeof args.language === 'string' ? { language: args.language as BroadsheetHtmlRequest['language'] } : {}),
        includeDeepLink: isExportDeepLinkEnabled(readStoredSettings()),
      }
      const built = buildBroadsheetHtml(db, request, { now: new Date() })
      if (!built.ok || !built.html) return fail('NOT_FOUND', built.error || '无法生成大报 HTML（该日期可能尚无本地晨报）')
      const fallbackName = `glassnews-briefing-${kind}-${request.dateKey || request.weekKey || new Date().toISOString().slice(0, 10)}`
      const rawName = typeof args.filename === 'string' && args.filename.trim() ? args.filename.trim() : fallbackName
      const safeName = rawName.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || fallbackName
      const saved = saveBroadsheetHtmlToVault(readStoredSettings(), safeName, built.html)
      if (!saved.ok || !saved.filePath) return fail('DESKTOP_ACTION_FAILED', saved.error || '写入本地 Vault 失败')
      return {
        ok: true,
        data: {
          kind,
          title: built.title,
          bytes: built.bytes ?? built.html.length,
          fileName: basename(saved.filePath),
          vaultSubdir: 'Briefings',
          paperTheme: request.paperTheme ?? 'studio-white',
          language: request.language ?? 'zh-CN',
        },
      }
    },
    async trigger_local_sync() {
      const root = asRecord(readStoredSettings())
      const settings = sanitizeLocalSyncSettings(root.sync)
      if (!settings.enabled) {
        return fail('INVALID_ARGUMENT', '本地跨设备同步尚未启用：请先在桌面端「设置 → 诊断与维护」开启并保存配置。')
      }
      const db = getDatabase()
      const passphrase = settings.passphraseProtected ? readSyncPassphrase() : null
      if (settings.passphraseProtected && !passphrase) {
        return fail('INVALID_ARGUMENT', '未配置同步口令：请先在桌面端保存端到端口令。')
      }
      const deviceId = settings.deviceName || 'local-device'
      let result
      if (settings.mode === 'webdav') {
        const webdav = settings.webdav
        const secret = readWebdavSyncSecret()
        if (!webdav?.url || !secret) {
          return fail('INVALID_ARGUMENT', 'WebDAV 配置或凭据不完整：请先在桌面端完成配置。')
        }
        result = await syncLocalWebdav(db, {
          webdav: {
            url: webdav.url,
            username: webdav.username,
            password: secret,
            remotePath: webdav.remotePath,
            allowLanSelfHosted: webdav.allowLanSelfHosted,
          },
          deviceId,
          passphrase,
          now: new Date(),
        })
      } else {
        result = syncLocalFolderSync(db, {
          folderPath: settings.folderPath,
          deviceId,
          passphrase,
          now: new Date(),
        })
      }
      if (!result.ok) {
        return fail('DESKTOP_ACTION_FAILED', result.error || result.skippedReason || '本地同步失败')
      }
      return { ok: true, data: result }
    },
  }
}

export function buildAgentClientConfig(kind: AgentClientKind, port: number, token: string, cliPath = 'glassnews'): string {
  const url = `http://127.0.0.1:${port}/mcp`
  if (kind === 'claude-desktop') {
    return JSON.stringify({
      mcpServers: {
        glassnews: {
          command: 'npx',
          args: ['-y', 'mcp-remote', url, '--header', `Authorization: Bearer ${token}`],
        },
      },
    }, null, 2)
  }
  if (kind === 'cursor') {
    return JSON.stringify({
      mcpServers: {
        glassnews: { url, headers: { Authorization: `Bearer ${token}` } },
      },
    }, null, 2)
  }
  if (kind === 'codex') {
    return `[mcp_servers.glassnews]\ncommand = "${cliPath}"\nargs = ["mcp"]\nenv = { GLASSNEWS_DATA_DIR = "${app.getPath('userData').replace(/\\/g, '\\\\')}", GLASSNEWS_AGENT_PORT = "${port}", GLASSNEWS_AGENT_TOKEN = "${token}" }\n`
  }
  return JSON.stringify({
    mcpServers: {
      glassnews: {
        transport: 'streamable-http',
        url,
        headers: { Authorization: `Bearer ${token}` },
        command: cliPath,
        args: ['mcp'],
      },
    },
  }, null, 2)
}

export function registerMcpIpc(ctx: MainIpcContext): void {
  let server: LoopbackServerHandle | null = null
  let lastError: string | undefined
  let lifecycle: Promise<void> = Promise.resolve()
  const userDataDir = app.getPath('userData')

  function ensureAgentToken(forceRotate = false): { ok: true; token: string } | { ok: false; error: string } {
    if (!forceRotate) {
      const existing = readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY)
      if (existing && existing.length >= 32) return { ok: true, token: existing }
    }
    const token = randomBytes(32).toString('hex')
    const saved = saveCredential(AGENT_TOKEN_CREDENTIAL_KEY, token)
    if (!saved.ok) return { ok: false, error: saved.error || '无法通过系统密钥环保存 Agent 令牌' }
    return { ok: true, token }
  }

  function buildStatus(): AgentApiStatus {
    const settings = readNormalizedAgentSettings(readStoredSettings())
    const token = readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY)
    const port = server?.ok ? server.port : settings.port
    return {
      enabled: settings.enabled,
      running: Boolean(server?.ok),
      port,
      url: `http://127.0.0.1:${port}`,
      tokenConfigured: Boolean(token),
      maskedToken: token ? `••••••••${token.slice(-4)}` : undefined,
      allowWrites: settings.allowWrites,
      allowAiExecution: settings.allowAiExecution,
      allowWebhookPush: settings.allowWebhookPush,
      error: lastError,
    }
  }

  async function stopServer(): Promise<void> {
    const current = server
    server = null
    if (current) {
      try { await current.close() } catch { /* ignore */ }
    }
  }

  async function applyLifecycle(): Promise<void> {
    lifecycle = lifecycle.then(async () => {
      await stopServer()
      lastError = undefined
      const settings = readNormalizedAgentSettings(readStoredSettings())
      if (!settings.enabled) return
      const tokenResult = ensureAgentToken(false)
      if (!tokenResult.ok) {
        lastError = tokenResult.error
        return
      }
      const core = new GlassNewsCoreService({
        dataDir: userDataDir,
        desktopActions: createDesktopActions(),
      })
      const handle = await startLoopbackAgentServer({
        port: settings.port,
        core,
        getToken: () => readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY),
        host: '127.0.0.1',
      })
      if (!handle.ok) {
        lastError = handle.error
        server = null
        return
      }
      server = handle
      ctx.logger?.info('local agent loopback server started', { port: handle.port })
    }).catch((error) => {
      lastError = error instanceof Error ? error.message : '本地 Agent 服务启动失败'
    })
    await lifecycle
  }

  ipcMain.handle('mcp:get-status', () => buildStatus())

  ipcMain.handle('mcp:set-config', async (_event, rawPatch: unknown) => {
    try {
      const patch = sanitizeAgentPatch(rawPatch)
      writeAgentPatchToSettings(patch)
      await applyLifecycle()
      return { ok: true, status: buildStatus() }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '保存 Agent 与 MCP 配置失败', status: buildStatus() }
    }
  })

  ipcMain.handle('mcp:rotate-token', async () => {
    const result = ensureAgentToken(true)
    if (!result.ok) return { ok: false, error: result.error, status: buildStatus() }
    return { ok: true, status: buildStatus() }
  })

  ipcMain.handle('mcp:get-client-config', (_event, rawKind: unknown) => {
    const kind: AgentClientKind = rawKind === 'claude-desktop' || rawKind === 'cursor' || rawKind === 'codex' || rawKind === 'openclaw'
      ? rawKind
      : 'claude-desktop'
    const token = readDecryptedCredential(AGENT_TOKEN_CREDENTIAL_KEY)
    if (!token) return { ok: false, error: '尚未生成 Agent 令牌，请先开启本地 Agent 与 MCP 端点。' }
    const settings = readNormalizedAgentSettings(readStoredSettings())
    const port = server?.ok ? server.port : settings.port
    const cliPath = isAbsolute(process.execPath) ? 'glassnews' : 'glassnews'
    return { ok: true, kind, text: buildAgentClientConfig(kind, port, token, cliPath) }
  })

  ipcMain.handle('mcp:open-endpoint-info', () => {
    const status = buildStatus()
    return { ok: true, url: `${status.url}/mcp`, health: `${status.url}/api/v1/health` }
  })

  app.once('will-quit', () => {
    void stopServer()
  })
  void applyLifecycle()
}
