import { handleAsset } from '../../stability/storage-fault'
import { clipboard as electronClipboard, ipcMain } from 'electron'
import type {
  AddDossierItemInput,
  CreateDossierInput,
  DossierItemKind,
  DossierListFilter,
  DossierPlatform,
  DossierStatus,
  UpdateDossierInput,
} from '../../../src/contracts/dossier'
import type { VaultExportResult } from '../../../src/contracts/r8'
import { getDatabase } from '../../backend/database'
import {
  abortDossierAiRun,
  runDossierAiFactCheck,
  runDossierAiOutline,
  type DossierAiProviderConfig,
} from '../../backend/dossier-ai-runner'
import {
  addDossierItem,
  buildDossierPacket,
  createDossier,
  deleteDossier,
  getDossier,
  listDossierDrafts,
  listDossiers,
  removeDossierItem,
  reorderDossierItems,
  updateDossier,
  updateDossierItemNote,
} from '../../backend/dossier-store'
import {
  DEFAULT_SIYUAN_BASE_URL,
  exportDossierToSiyuan,
  listSiyuanNotebooks,
  testSiyuanConnection,
} from '../../backend/siyuan-exporter'
import { buildResearchBrief } from '../../../src/lib/creator-briefs'
import { asRecord } from '../../desktop-settings'
import { isExportDeepLinkEnabled } from '../../deep-link-format'
import {
  deleteSiyuanToken,
  readDecryptedCredential,
  readSiyuanToken,
  readStoredSettings,
  saveSiyuanToken,
} from '../../settings-service'
import {
  exportMarkdownToVault,
  savePngCardsToDirectoryWithDialog,
  saveTextFileWithDialog,
  type VaultExportConfig,
} from '../../vault-export-service'
import type { MainIpcContext } from '../types'

const PLATFORMS: readonly DossierPlatform[] = ['wechat', 'bilibili', 'xiaohongshu', 'research']
const STATUSES: readonly DossierStatus[] = ['inbox', 'researching', 'drafting', 'published']
const ITEM_KINDS: readonly DossierItemKind[] = ['topic', 'saved', 'highlight', 'note']

function bounded(value: unknown, maxLen = 200): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : ''
}

type ResolvedDossierAiProvider =
  | { ok: true; provider: DossierAiProviderConfig }
  | { ok: false; errorCode: 'no_provider' | 'no_api_key'; errorMessage: string }

function resolveDossierAiProvider(): ResolvedDossierAiProvider {
  const noProvider: ResolvedDossierAiProvider = {
    ok: false,
    errorCode: 'no_provider',
    errorMessage: '请先在设置 → AI 与模型中启用并配置 BYOK 模型服务商',
  }
  const stored = asRecord(readStoredSettings())
  const byok = asRecord(stored.byok)
  if (!byok || byok.enabled !== true) return noProvider
  const slots = asRecord(byok.slots)
  const reportModel = String(slots.reportModel ?? '').trim()
  const providers = Array.isArray(byok.providers) ? byok.providers : []
  const enabledProviders = providers.filter(
    (p): p is Record<string, unknown> => Boolean(p) && typeof p === 'object' && (p as Record<string, unknown>).enabled === true,
  )
  if (enabledProviders.length === 0) return noProvider

  const activeProviderId = String(byok.activeProviderId ?? '').trim()
  let chosen = enabledProviders.find((p) => String(p.id ?? '') === activeProviderId) ?? enabledProviders[0]

  // Allow slot formatted as "providerId:model"
  let model = reportModel
  if (reportModel.includes(':')) {
    const [slotPid, ...rest] = reportModel.split(':')
    const matched = enabledProviders.find((p) => String(p.id ?? '') === slotPid)
    if (matched) {
      chosen = matched
      model = rest.join(':').trim()
    }
  }

  const providerId = String(chosen.id ?? '').trim()
  const kind = String(chosen.kind ?? 'openai-compatible') as DossierAiProviderConfig['kind']
  const baseUrl = String(chosen.baseUrl ?? '').trim()
  const finalModel = model || String(chosen.defaultModel ?? chosen.model ?? '').trim()
  if (!providerId || !baseUrl || !finalModel) return noProvider

  const rawBudget = Number(byok.dossierTokenBudget)
  const tokenBudget =
    Number.isFinite(rawBudget) && rawBudget >= 2000
      ? Math.min(64_000, Math.round(rawBudget))
      : 12_000

  const secret = kind === 'ollama' ? undefined : readDecryptedCredential(providerId) ?? undefined
  if (kind !== 'ollama' && !secret?.trim()) {
    return {
      ok: false,
      errorCode: 'no_api_key',
      errorMessage: '当前模型服务商尚未配置 API Key，请先在设置 → AI 与模型中填入密钥后再重试',
    }
  }
  return {
    ok: true,
    provider: {
      providerId,
      kind,
      baseUrl,
      model: finalModel,
      secret,
      tokenBudget,
    },
  }
}

function resolveVaultConfig(): VaultExportConfig {
  const stored = readStoredSettings() as { vault?: Partial<VaultExportConfig> } | null
  const storedVault = stored && typeof stored === 'object' ? stored.vault : undefined
  return {
    directory: '',
    layout: 'subfolders',
    articlesDir: 'Articles',
    briefingsDir: 'Briefings',
    topicsDir: 'Topics',
    dossiersDir: 'Dossiers',
    conflictPolicy: 'update-owned',
    includeBodyInExport: false,
    includeTranslationInExport: false,
    ...(storedVault ?? {}),
    includeDeepLink: isExportDeepLinkEnabled(stored) && storedVault?.includeDeepLink !== false,
  }
}

function resolveSiyuanSettings(): { enabled: boolean; baseUrl: string; notebookId: string; basePath: string } {
  const stored = asRecord(readStoredSettings())
  const vault = asRecord(stored.vault)
  const siyuan = asRecord(vault.siyuan)
  return {
    enabled: siyuan.enabled === true,
    baseUrl: String(siyuan.baseUrl ?? '').trim() || DEFAULT_SIYUAN_BASE_URL,
    notebookId: String(siyuan.notebookId ?? '').trim(),
    basePath: String(siyuan.basePath ?? '').trim() || '/GlassNews/Dossiers',
  }
}

export function registerR19DossierIpc(ctx: MainIpcContext): void {
  function database() {
    if (ctx.backupRestoreInFlight || ctx.isQuitting) throw new Error('Workspace is unavailable')
    return getDatabase()
  }

  ipcMain.handle('dossier:list', (_event, rawFilter?: unknown) => {
    const rec = asRecord(rawFilter)
    const filter: DossierListFilter = {
      status:
        rec.status === 'all' || STATUSES.includes(rec.status as DossierStatus)
          ? (rec.status as DossierListFilter['status'])
          : undefined,
      targetPlatform:
        rec.targetPlatform === 'all' || PLATFORMS.includes(rec.targetPlatform as DossierPlatform)
          ? (rec.targetPlatform as DossierListFilter['targetPlatform'])
          : undefined,
      query: bounded(rec.query, 120) || undefined,
      limit:
        typeof rec.limit === 'number' && Number.isFinite(rec.limit)
          ? Math.min(200, Math.max(1, Math.round(rec.limit)))
          : undefined,
    }
    return listDossiers(database(), filter)
  })

  ipcMain.handle('dossier:get', (_event, dossierId: unknown) => {
    const id = bounded(dossierId, 160)
    if (!id) return null
    return getDossier(database(), id)
  })

  handleAsset(ipcMain, 'dossier:create', (_event, rawInput: unknown) => {
    const rec = asRecord(rawInput)
    const input: CreateDossierInput = {
      title: bounded(rec.title, 160) || '未命名选题单',
      angleNote: bounded(rec.angleNote, 2000),
      targetPlatform: PLATFORMS.includes(rec.targetPlatform as DossierPlatform)
        ? (rec.targetPlatform as DossierPlatform)
        : 'wechat',
      status: STATUSES.includes(rec.status as DossierStatus)
        ? (rec.status as DossierStatus)
        : 'inbox',
      tags: Array.isArray(rec.tags)
        ? rec.tags.map((t) => bounded(t, 40)).filter(Boolean).slice(0, 12)
        : [],
      draftMarkdown: typeof rec.draftMarkdown === 'string' ? rec.draftMarkdown.slice(0, 100_000) : '',
    }
    return createDossier(database(), input)
  })

  handleAsset(ipcMain, 'dossier:update', (_event, dossierId: unknown, rawPatch: unknown) => {
    const id = bounded(dossierId, 160)
    if (!id) return null
    const rec = asRecord(rawPatch)
    const patch: UpdateDossierInput = {}
    if (typeof rec.title === 'string') patch.title = bounded(rec.title, 160)
    if (typeof rec.angleNote === 'string') patch.angleNote = bounded(rec.angleNote, 2000)
    if (PLATFORMS.includes(rec.targetPlatform as DossierPlatform)) {
      patch.targetPlatform = rec.targetPlatform as DossierPlatform
    }
    if (STATUSES.includes(rec.status as DossierStatus)) {
      patch.status = rec.status as DossierStatus
    }
    if (Array.isArray(rec.tags)) {
      patch.tags = rec.tags.map((t) => bounded(t, 40)).filter(Boolean).slice(0, 12)
    }
    if (typeof rec.draftMarkdown === 'string') {
      patch.draftMarkdown = rec.draftMarkdown.slice(0, 100_000)
    }
    return updateDossier(database(), id, patch)
  })

  handleAsset(ipcMain, 'dossier:delete', (_event, dossierId: unknown) => {
    const id = bounded(dossierId, 160)
    if (!id) return { ok: false }
    return { ok: deleteDossier(database(), id) }
  })

  handleAsset(ipcMain, 'dossier:add-item', (_event, dossierId: unknown, rawInput: unknown) => {
    const id = bounded(dossierId, 160)
    const rec = asRecord(rawInput)
    const itemKind = ITEM_KINDS.includes(rec.itemKind as DossierItemKind)
      ? (rec.itemKind as DossierItemKind)
      : 'note'
    const input: AddDossierItemInput = {
      itemKind,
      entityId: bounded(rec.entityId, 300),
      title: bounded(rec.title, 240) || '未命名素材',
      url: bounded(rec.url, 1200) || undefined,
      excerpt: bounded(rec.excerpt, 1000),
      userNote: bounded(rec.userNote, 1000),
    }
    if (!id || (itemKind !== 'note' && !input.entityId)) return null
    return addDossierItem(database(), id, input)
  })

  handleAsset(ipcMain, 'dossier:remove-item', (_event, dossierId: unknown, itemId: unknown) => {
    const dId = bounded(dossierId, 160)
    const iId = bounded(itemId, 160)
    if (!dId || !iId) return { ok: false }
    return { ok: removeDossierItem(database(), dId, iId) }
  })

  handleAsset(ipcMain, 'dossier:reorder-items', (_event, dossierId: unknown, itemIds: unknown) => {
    const dId = bounded(dossierId, 160)
    if (!dId || !Array.isArray(itemIds)) return { ok: false }
    const ids = itemIds.map((x) => bounded(x, 160)).filter(Boolean)
    reorderDossierItems(database(), dId, ids)
    return { ok: true }
  })

  handleAsset(ipcMain, 'dossier:update-item-note', (_event, dossierId: unknown, itemId: unknown, userNote: unknown) => {
    const dId = bounded(dossierId, 160)
    const iId = bounded(itemId, 160)
    if (!dId || !iId) return null
    return updateDossierItemNote(database(), dId, iId, bounded(userNote, 1000))
  })

  ipcMain.handle('dossier:get-packet', (_event, dossierId: unknown) => {
    const id = bounded(dossierId, 160)
    if (!id) return null
    return buildDossierPacket(database(), id)
  })

  ipcMain.handle('dossier:list-drafts', (_event, dossierId: unknown) => {
    const id = bounded(dossierId, 160)
    if (!id) return []
    return listDossierDrafts(database(), id)
  })

  ipcMain.handle('dossier:run-ai-outline', async (_event, dossierId: unknown, platformRaw: unknown) => {
    const id = bounded(dossierId, 160)
    const packet = id ? buildDossierPacket(database(), id) : null
    if (!packet) {
      return { ok: false, status: 'failed', errorCode: 'not_found', errorMessage: '选题单不存在' }
    }
    const resolved = resolveDossierAiProvider()
    if (!resolved.ok) {
      return {
        ok: false,
        status: 'failed',
        errorCode: resolved.errorCode,
        errorMessage: resolved.errorMessage,
      }
    }
    const platform = PLATFORMS.includes(platformRaw as DossierPlatform)
      ? (platformRaw as DossierPlatform)
      : packet.dossier.targetPlatform
    return runDossierAiOutline(database(), packet, platform, resolved.provider)
  })

  ipcMain.handle('dossier:run-ai-fact-check', async (_event, dossierId: unknown, draftMarkdownRaw: unknown) => {
    const id = bounded(dossierId, 160)
    const packet = id ? buildDossierPacket(database(), id) : null
    if (!packet) {
      return { ok: false, status: 'failed', errorCode: 'not_found', errorMessage: '选题单不存在' }
    }
    const resolved = resolveDossierAiProvider()
    if (!resolved.ok) {
      return {
        ok: false,
        status: 'failed',
        errorCode: resolved.errorCode,
        errorMessage: resolved.errorMessage,
      }
    }
    const draftMarkdown =
      typeof draftMarkdownRaw === 'string' && draftMarkdownRaw.trim()
        ? draftMarkdownRaw
        : packet.dossier.draftMarkdown
    return runDossierAiFactCheck(database(), packet, draftMarkdown, resolved.provider)
  })

  ipcMain.handle('dossier:abort-ai', (_event, dossierId: unknown) => {
    const id = bounded(dossierId, 160)
    return { ok: Boolean(id && abortDossierAiRun(id)) }
  })

  ipcMain.handle('dossier:export-vault', (_event, dossierId: unknown, customMarkdown?: unknown): VaultExportResult => {
    const id = bounded(dossierId, 160)
    const packet = id ? buildDossierPacket(database(), id) : null
    if (!packet) return { ok: false, error: '选题单不存在' }
    const brief = buildResearchBrief(packet)
    const body = typeof customMarkdown === 'string' && customMarkdown.trim() ? customMarkdown : brief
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
    return exportMarkdownToVault(
      {
        kind: 'dossier',
        glassnewsId: `dossier:${packet.dossier.id}`,
        title: packet.dossier.title,
        markdown: `${frontmatter}${body}`,
        suggestedFilename: packet.dossier.title,
      },
      resolveVaultConfig(),
    )
  })

  ipcMain.handle('dossier:save-text-file', (_event, rawReq: unknown) => {
    const rec = asRecord(rawReq)
    const extensions = Array.isArray(rec.extensions)
      ? rec.extensions.map((e) => bounded(e, 16)).filter(Boolean)
      : ['txt']
    return saveTextFileWithDialog(
      {
        title: bounded(rec.title, 120) || '另存为文件',
        content: typeof rec.content === 'string' ? rec.content : '',
        suggestedFilename: bounded(rec.suggestedFilename, 120) || 'glassnews-export.txt',
        filterName: bounded(rec.filterName, 60) || 'Text',
        extensions,
      },
      ctx.mainWindow ?? undefined,
    )
  })

  ipcMain.handle('dossier:save-png-cards', (_event, rawReq: unknown) => {
    const rec = asRecord(rawReq)
    const rawCards = Array.isArray(rec.cards) ? rec.cards : []
    const cards = rawCards
      .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object')
      .map((c, idx) => ({
        filename: bounded(c.filename, 120) || `card-${idx + 1}.png`,
        dataUrl: typeof c.dataUrl === 'string' ? c.dataUrl : '',
      }))
      .filter((c) => c.dataUrl.startsWith('data:image/png;base64,'))
    return savePngCardsToDirectoryWithDialog(
      {
        singleFile: rec.singleFile === true,
        folderHint: bounded(rec.folderHint, 80) || 'xhs-cards',
        cards,
      },
      ctx.mainWindow ?? undefined,
    )
  })

  ipcMain.handle('clipboard:write-rich', (_event, rawPayload: unknown) => {
    const rec = asRecord(rawPayload)
    const html = typeof rec.html === 'string' ? rec.html : ''
    const text = typeof rec.text === 'string' ? rec.text : ''
    if (!html && !text) return { ok: false, error: '剪贴板内容为空' }
    ;(electronClipboard as unknown as { write(data: { html?: string; text?: string }): void }).write({ html, text })
    return { ok: true }
  })

  ipcMain.handle('siyuan:save-token', (_event, rawToken: unknown) => {
    return saveSiyuanToken(typeof rawToken === 'string' ? rawToken : '')
  })

  ipcMain.handle('siyuan:delete-token', () => {
    return deleteSiyuanToken()
  })

  ipcMain.handle('siyuan:test-connection', (_event, baseUrlOverride?: unknown) => {
    const cfg = resolveSiyuanSettings()
    const baseUrl = bounded(baseUrlOverride, 240) || cfg.baseUrl
    return testSiyuanConnection(baseUrl, readSiyuanToken() ?? undefined)
  })

  ipcMain.handle('siyuan:list-notebooks', (_event, baseUrlOverride?: unknown) => {
    const cfg = resolveSiyuanSettings()
    const baseUrl = bounded(baseUrlOverride, 240) || cfg.baseUrl
    return listSiyuanNotebooks(baseUrl, readSiyuanToken() ?? undefined)
  })

  ipcMain.handle('siyuan:export-dossier', (_event, rawReq: unknown) => {
    const rec = asRecord(rawReq)
    const cfg = resolveSiyuanSettings()
    if (!cfg.enabled) {
      return { ok: false, errorCode: 'SIYUAN_DISABLED', error: '思源笔记导出尚未在设置中启用' }
    }
    const dossierId = bounded(rec.dossierId, 160)
    const packet = dossierId ? buildDossierPacket(database(), dossierId) : null
    if (!packet) return { ok: false, error: '选题单不存在' }
    const brief = buildResearchBrief(packet)
    const markdown =
      typeof rec.markdown === 'string' && rec.markdown.trim() ? rec.markdown : brief
    return exportDossierToSiyuan({
      baseUrl: bounded(rec.baseUrl, 240) || cfg.baseUrl,
      token: readSiyuanToken() ?? undefined,
      notebookId: bounded(rec.notebookId, 120) || cfg.notebookId,
      basePath: bounded(rec.basePath, 200) || cfg.basePath,
      title: packet.dossier.title,
      markdown,
      glassnewsId: `dossier:${packet.dossier.id}`,
      includeDeepLink: isExportDeepLinkEnabled(readStoredSettings()),
    })
  })
}
