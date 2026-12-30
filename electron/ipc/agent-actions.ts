import { basename } from 'node:path'
import { markReadItems, markUnreadItems } from '../backend/read-state'
import { refreshPendingIndex } from '../backend/search-index'
import { runBackendDebate, runSwarm, syncBackendAll } from '../backend-service'
import { buildSyncAllOptionsFromSettings } from '../background-sync'
import { readStoredSettings, readSyncPassphrase, readWebdavSyncSecret, readWebhookSecret } from '../settings-service'
import { getDatabase } from '../backend/database'
import { addDossierItem, buildDossierPacket, createDossier, getDossier, updateDossier } from '../backend/dossier-store'
import { buildCreatorBrief, buildResearchBrief } from '../../src/lib/creator-briefs'
import { exportMarkdownToVault, type VaultExportConfig } from '../vault-export-service'
import type { DossierPlatform, DossierStatus } from '../../src/contracts/dossier'
import type { BroadsheetHtmlRequest } from '../../src/contracts/r21'
import { sanitizeLocalSyncSettings } from '../../src/contracts/r21-settings'
import { buildBroadsheetHtml, saveBroadsheetHtmlToVault } from '../backend/broadsheet-html-exporter'
import { isExportDeepLinkEnabled } from '../deep-link-format'
import { syncLocalFolderSync, syncLocalWebdav } from '../backend/local-sync-engine'
import { type DesktopToolAction } from '../mcp/core-service'
import type { ToolEnvelope } from '../mcp/core-service'
import { createAgentWebhookPushController } from '../mcp/webhook-push'
import { asRecord, fail } from './agent-settings'
import { resolveModelProvider, toggleBookmark, updateKeywordFilters, manageRssFeed, saveSearchWatchFeed } from './agent-workspace'
import { runtime } from '../stability/runtime'
import { isAnySyncLeaseInFlight, runExclusiveSync, tryAcquireSyncLease } from '../sync-coordinator'
import { hasRunningSync } from '../backend/sync-engine'

export interface DesktopActionGate {
  isRestoreInFlight?: () => boolean
  isQuitting?: () => boolean
}

export function createDesktopActions(gate: DesktopActionGate = {}): Partial<Record<string, DesktopToolAction>> {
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
      return runExclusiveSync<ToolEnvelope>(
        'full',
        () => fail('DESKTOP_ACTION_FAILED', '已有同步或重算正在进行中，请稍候重试。'),
        async () => {
          const result = await syncBackendAll(buildSyncAllOptionsFromSettings({ sources: { ...sources, networkMode } }))
          try { refreshPendingIndex() } catch { /* ignore index refresh */ }
          return { ok: true, data: { ...result } }
        },
      )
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
      if (!provider) return fail('MODEL_REQUIRED', '未配置可用的研判模型（需先在「设置 → AI 与模型」启用服务商并选择研判模型）。')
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
      if (!provider) return fail('MODEL_REQUIRED', '未配置可用的推演模型（需先在「设置 → AI 与模型」启用服务商并选择推演模型）。')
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
        return fail('INVALID_ARGUMENT', '尚未在桌面端「设置 → 效率与连接」绑定本地笔记库目录。')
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
      if (gate.isRestoreInFlight?.() || gate.isQuitting?.() || runtime.safe) {
        return fail('DESKTOP_ACTION_FAILED', '正在恢复工作台、退出或处于安全模式，暂不能执行本地同步。')
      }
      const root = asRecord(readStoredSettings())
      const settings = sanitizeLocalSyncSettings(root.sync)
      if (!settings.enabled) {
        return fail('INVALID_ARGUMENT', '本地跨设备同步尚未启用：请先在桌面端「设置 → 数据与维护 → 同步与传输」开启并保存配置。')
      }
      if (isAnySyncLeaseInFlight() || hasRunningSync()) {
        return fail('DESKTOP_ACTION_FAILED', '已有同步任务正在进行中，请稍候重试。')
      }
      const release = tryAcquireSyncLease('local')
      if (!release) return fail('DESKTOP_ACTION_FAILED', '本地同步正在进行中，请稍候重试。')
      try {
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
          result = await syncLocalFolderSync(db, {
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
      } finally {
        release()
      }
    },
  }
}
