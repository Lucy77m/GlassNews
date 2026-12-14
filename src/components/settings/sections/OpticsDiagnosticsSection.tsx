import { useEffect, useRef, useState } from 'react'
import {
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  RefreshCw,
  RotateCw,
  ShieldOff,
  Trash2,
  Upload,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
  GlassButtonGroupSeparator,
  GlassSlideToConfirm,
} from '@/components/liquid-glass'
import type { BackupImportResult, DesktopRuntimeCapabilities, StorageStats } from '@/env'
import type { OfflineMediaStats, SearchIndexStats } from '@/contracts/r8'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { clearTranslationCache, useTranslationState } from '@/lib/translation-store'
import { useAppUpdater } from '@/lib/use-app-updater'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import { DEFAULT_SETTINGS } from '@/settings/defaults'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import {
  clearAllCredentials,
  exportSettingsJson,
  importSettingsJson,
  resetAllSettings,
  updateSettings,
} from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { ReclusterButton } from './sources/ReclusterButton'

type OpticsDiagnosticsSectionProps = {
  settings: SettingsV1
  probe: LiquidGlassProbe | null
  storageBackend: PlatformStorageBackend
  credentialCount: number
  onToast: (message: string) => void
  onRefreshBackend?: () => Promise<unknown>
}

export function OpticsDiagnosticsSection({
  settings,
  probe,
  storageBackend,
  credentialCount,
  onToast,
  onRefreshBackend,
}: OpticsDiagnosticsSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [confirmClearKeys, setConfirmClearKeys] = useState(false)
  const [backupBusy, setBackupBusy] = useState<'export' | 'import' | null>(null)
  const [confirmFullRestore, setConfirmFullRestore] = useState(false)
  const [fullBackupError, setFullBackupError] = useState<string | null>(null)
  const [restoredResult, setRestoredResult] = useState<BackupImportResult | null>(null)
  const translationState = useTranslationState()
  const cachedTranslationCount = Object.keys(translationState.cache.entries).length
  const updater = useAppUpdater()
  const [capabilities, setCapabilities] = useState<DesktopRuntimeCapabilities | null>(null)
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null)
  const [pruningStorage, setPruningStorage] = useState(false)
  const [offlineMediaStats, setOfflineMediaStats] = useState<OfflineMediaStats | null>(null)
  const [clearingOfflineMedia, setClearingOfflineMedia] = useState(false)
  const [searchIndexStats, setSearchIndexStats] = useState<SearchIndexStats | null>(null)
  const [rebuildingSearchIndex, setRebuildingSearchIndex] = useState(false)
  const [meta, setMeta] = useState<{
    appVersion: string
    electronVersion: string
    chromeVersion: string
    nodeVersion: string
    platform: string
    safeStorageAvailable: boolean
    settingsFileReady: boolean
  } | null>(null)

  useEffect(() => {
    let active = true
    const desktop = getPlatformAdapter().desktop
    if (desktop?.getDiagnosticsMeta) {
      void desktop.getDiagnosticsMeta().then((res) => {
        if (active) setMeta(res)
      })
    }
    if (desktop?.getRuntimeCapabilities) {
      void desktop.getRuntimeCapabilities().then((res) => {
        if (active) setCapabilities(res)
      })
    }
    if (desktop?.storage?.getStats) {
      void desktop.storage.getStats().then((res) => {
        if (active) setStorageStats(res)
      })
    }
    void getPlatformAdapter()
      .offlineMedia.getStats()
      .then((res) => {
        if (active) setOfflineMediaStats(res)
      })
      .catch(() => {})
    void getPlatformAdapter()
      .search.stats()
      .then((res) => {
        if (active) setSearchIndexStats(res)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const handleExportConfig = () => {
    const json = exportSettingsJson()
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `glassnews-settings-${new Date().toISOString().slice(0, 10)}.json`
    link.click()
    URL.revokeObjectURL(url)
    onToast('配置文件已导出（已自动移除所有密钥）')
  }

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return
    setImportError(null)
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('设置文件不能超过 5 MiB')
      const text = await file.text()
      const res = importSettingsJson(text)
      if (!res.ok) {
        setImportError(res.error)
        return
      }
      onToast('已校验并导入配置')
    } catch {
      setImportError('读取文件失败，当前配置未受影响')
    }
  }

  const handleCopyDiagnostics = async () => {
    const report = {
      app: 'GlassNews',
      version: meta?.appVersion ?? '0.1.0',
      license: 'MIT',
      storageBackend,
      safeStorageAvailable: meta?.safeStorageAvailable ?? false,
      electron: meta?.electronVersion ?? 'browser-preview',
      chrome: meta?.chromeVersion ?? navigator.userAgent,
      platform: meta?.platform ?? navigator.platform,
      liquidGlass: probe ?? 'unavailable',
      typography: {
        fontScale: settings.appearance.fontScale,
        density: settings.appearance.density,
        motion: settings.motion.mode,
      },
    }
    await navigator.clipboard?.writeText(JSON.stringify(report, null, 2))
    onToast('诊断信息已复制到剪贴板')
  }

  return (
    <div className="space-y-7">
      <section aria-label="桌面行为与启动">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          桌面行为与启动
        </h2>

        <SettingRow
          label="关闭窗口时"
          description="默认收起至系统托盘继续后台同步；切为直接退出时点击关闭按钮会结束进程。"
          modified={settings.desktop.closeBehavior !== DEFAULT_SETTINGS.desktop.closeBehavior}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              desktop: { ...prev.desktop, closeBehavior: DEFAULT_SETTINGS.desktop.closeBehavior },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="关闭窗口时行为"
            value={settings.desktop.closeBehavior}
            onChange={(closeBehavior) =>
              updateSettings((prev) => ({
                ...prev,
                desktop: { ...prev.desktop, closeBehavior },
              }))
            }
            options={[
              { value: 'tray', label: '最小化到托盘' },
              { value: 'quit', label: '直接退出' },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="开机自动启动"
          description={
            capabilities && !capabilities.canSetLoginItem
              ? capabilities.loginItemHint ?? '仅正式安装的桌面版支持开机自启。'
              : '随系统登录自动启动 GlassNews，保持热点持续同步。'
          }
          modified={settings.desktop.launchAtLogin !== DEFAULT_SETTINGS.desktop.launchAtLogin}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              desktop: { ...prev.desktop, launchAtLogin: DEFAULT_SETTINGS.desktop.launchAtLogin },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="开机自动启动"
            value={settings.desktop.launchAtLogin ? 'on' : 'off'}
            onChange={(next) => {
              if (capabilities && !capabilities.canSetLoginItem) {
                onToast(capabilities.loginItemHint ?? '仅正式安装的桌面版支持开机自启')
                return
              }
              updateSettings((prev) => ({
                ...prev,
                desktop: { ...prev.desktop, launchAtLogin: next === 'on' },
              }))
            }}
            options={[
              { value: 'off', label: '关闭' },
              { value: 'on', label: '开启' },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="开机自启时静默进托盘"
          description="启用后，随系统自动启动时隐藏主界面，仅在系统托盘常驻。"
          modified={settings.desktop.startHiddenInTray !== DEFAULT_SETTINGS.desktop.startHiddenInTray}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              desktop: {
                ...prev.desktop,
                startHiddenInTray: DEFAULT_SETTINGS.desktop.startHiddenInTray,
              },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="开机自启时静默进托盘"
            value={settings.desktop.startHiddenInTray ? 'on' : 'off'}
            onChange={(next) =>
              updateSettings((prev) => ({
                ...prev,
                desktop: { ...prev.desktop, startHiddenInTray: next === 'on' },
              }))
            }
            options={[
              { value: 'off', label: '显示主界面' },
              { value: 'on', label: '静默进托盘' },
            ]}
          />
        </SettingRow>
      </section>

      <section aria-label="版本与检查更新">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          版本与检查更新
        </h2>

        <SettingRow
          label={`当前版本 v${updater.state.currentVersion || meta?.appVersion || '0.1.0'}${updater.state.portable ? ' · 便携版' : ''}`}
          description={
            updater.state.message ??
            (updater.state.status === 'available' && updater.state.latestVersion
              ? `发现新版本 v${updater.state.latestVersion}`
              : '通过系统代理或自定义代理检查发布通道更新。')
          }
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            <EditorialButton
              variant="secondary"
              size="sm"
              disabled={updater.state.status === 'checking' || updater.state.status === 'downloading'}
              icon={<RefreshCw size={13} />}
              onClick={() => {
                void updater.checkForUpdates(settings.updates.includePrerelease).then((res) => {
                  if (res.message) onToast(res.message)
                })
              }}
            >
              {updater.state.status === 'checking' ? '检查中…' : '检查更新'}
            </EditorialButton>

            {updater.state.status === 'available' && !updater.state.portable && (
              <EditorialButton
                variant="primary"
                size="sm"
                icon={<Download size={13} />}
                onClick={() => {
                  void updater.downloadUpdate()
                }}
              >
                下载更新
              </EditorialButton>
            )}

            {updater.state.status === 'downloaded' && !updater.state.portable && (
              <EditorialButton
                variant="primary"
                size="sm"
                icon={<RotateCw size={13} />}
                onClick={() => {
                  void updater.installUpdate()
                }}
              >
                重启并安装
              </EditorialButton>
            )}

            {(updater.state.portable || updater.state.status === 'error') &&
              updater.state.downloadUrl && (
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  icon={<ExternalLink size={13} />}
                  onClick={() => {
                    void updater.openDownloadPage()
                  }}
                >
                  前往下载页
                </EditorialButton>
              )}
          </div>
        </SettingRow>

        <SettingRow
          label="启动时自动检查更新"
          description="应用启动 15 秒后在后台静默检查一次新版本，不会打断当前阅读。"
          modified={settings.updates.autoCheckOnStartup !== DEFAULT_SETTINGS.updates.autoCheckOnStartup}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              updates: {
                ...prev.updates,
                autoCheckOnStartup: DEFAULT_SETTINGS.updates.autoCheckOnStartup,
              },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="启动时自动检查更新"
            value={settings.updates.autoCheckOnStartup ? 'on' : 'off'}
            onChange={(next) =>
              updateSettings((prev) => ({
                ...prev,
                updates: { ...prev.updates, autoCheckOnStartup: next === 'on' },
              }))
            }
            options={[
              { value: 'off', label: '关闭' },
              { value: 'on', label: '开启' },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="接收预览版更新"
          description="默认仅提示正式稳定版本；开启后同时检查预发布版本。"
          modified={settings.updates.includePrerelease !== DEFAULT_SETTINGS.updates.includePrerelease}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              updates: {
                ...prev.updates,
                includePrerelease: DEFAULT_SETTINGS.updates.includePrerelease,
              },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="接收预览版更新"
            value={settings.updates.includePrerelease ? 'on' : 'off'}
            onChange={(next) =>
              updateSettings((prev) => ({
                ...prev,
                updates: { ...prev.updates, includePrerelease: next === 'on' },
              }))
            }
            options={[
              { value: 'off', label: '仅稳定版' },
              { value: 'on', label: '含预览版' },
            ]}
          />
        </SettingRow>
      </section>

      <section aria-label="本地存储与保留期">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          本地存储与保留期
        </h2>

        <SettingRow
          label="新闻与缓存保留期"
          description="超期的普通热点、正文缓存与未追踪仓库缓存会自动清理；已追踪议题、收藏文章、复盘记录、研判记录与已追踪仓库始终受保护。"
          modified={settings.storage.retentionDays !== DEFAULT_SETTINGS.storage.retentionDays}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              storage: { ...prev.storage, retentionDays: DEFAULT_SETTINGS.storage.retentionDays },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="新闻与缓存保留期"
            value={String(settings.storage.retentionDays)}
            onChange={(next) => {
              const parsed = Number(next) as 0 | 7 | 14 | 30 | 90
              updateSettings((prev) => ({
                ...prev,
                storage: { ...prev.storage, retentionDays: parsed },
              }))
            }}
            options={[
              { value: '7', label: '7 天' },
              { value: '14', label: '14 天' },
              { value: '30', label: '30 天' },
              { value: '90', label: '90 天' },
              { value: '0', label: '永久' },
            ]}
          />
        </SettingRow>

        {!!storageStats?.pendingDocs && <p role="status">待更新搜索文档 {storageStats.pendingDocs} 条，下次搜索时重试</p>}
        {storageStats?.conflicts?.map(item=><div key={item.legacy}>
          <p>旧快捕「{item.title}」未自动合并，已保留原件。</p>
          {item.candidates.map(c=><button key={c.id} type="button" onClick={()=>{
            if(window.confirm('关联至「'+c.title+'」并重载工作台？'))
              void getPlatformAdapter().desktop?.storage?.resolveTopic?.(item.legacy,c.id).catch(()=>window.alert('关联冲突，已保留原件'))
          }}>关联至 {c.title} · {c.id}</button>)}
        </div>)}
        <SettingRow
          label="本地数据占用与维护"
          description={
            storageStats
              ? `当前总计 ${(storageStats.totalBytes / (1024 * 1024)).toFixed(2)} MB（数据库 ${(storageStats.dbBytes / (1024 * 1024)).toFixed(2)} MB · 信息源 ${storageStats.counts.sources} 条 · 议题 ${storageStats.counts.topics} 个 · 正文缓存 ${storageStats.counts.articleCache} 篇 · 已读 ${storageStats.counts.readItems} 条）`
              : '查看本地数据库占用，或手动清理过期缓存并整理数据库空间。'
          }
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            <EditorialButton
              variant="secondary"
              size="sm"
              disabled={pruningStorage}
              icon={<Database size={13} />}
              onClick={() => {
                const storageApi = getPlatformAdapter().desktop?.storage
                if (!storageApi) {
                  onToast('当前运行环境暂不支持本地数据库整理')
                  return
                }
                setPruningStorage(true)
                void storageApi
                  .pruneNow(settings.storage.retentionDays)
                  .then(({ prune, stats }) => {
                    setStorageStats(stats)
                    const totalDeleted =
                      prune.deletedSources +
                      prune.deletedTopics +
                      prune.deletedArticleCache +
                      prune.deletedGithubCache +
                      prune.deletedReadItems
                    onToast(
                      totalDeleted > 0
                        ? `已清理 ${totalDeleted} 条过期记录并整理数据库`
                        : '数据库已完成整理，暂无过期记录需要清理',
                    )
                  })
                  .catch(() => {
                    onToast('整理数据库失败，请稍后重试')
                  })
                  .finally(() => {
                    setPruningStorage(false)
                  })
              }}
            >
              {pruningStorage ? '正在整理…' : '立即清理并整理数据库'}
            </EditorialButton>

            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FolderOpen size={13} />}
              onClick={() => {
                const desktop = getPlatformAdapter().desktop
                if (!desktop?.openUserDataDir) return
                void desktop.openUserDataDir()
              }}
            >
              打开本地数据目录
            </EditorialButton>

            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FileText size={13} />}
              onClick={() => {
                const desktop = getPlatformAdapter().desktop
                if (!desktop?.openLogsDir) return
                void desktop.openLogsDir()
              }}
            >
              打开日志目录
            </EditorialButton>
          </div>
        </SettingRow>

        <SettingRow
          label="离线配图空间上限"
          description="收藏文章与专刊离线快照会自动缓存正文与配图（单图 ≤ 2 MB，单篇 ≤ 12 张）；超出上限时按时间淘汰最早图片，不混入 JSON 备份。"
          modified={
            settings.storage.offlineMediaLimitMb !== DEFAULT_SETTINGS.storage.offlineMediaLimitMb
          }
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              storage: {
                ...prev.storage,
                offlineMediaLimitMb: DEFAULT_SETTINGS.storage.offlineMediaLimitMb,
              },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="离线配图空间上限"
            value={String(settings.storage.offlineMediaLimitMb)}
            onChange={(next) => {
              const parsed = Number(next) as 100 | 200 | 500
              updateSettings((prev) => ({
                ...prev,
                storage: { ...prev.storage, offlineMediaLimitMb: parsed },
              }))
            }}
            options={[
              { value: '100', label: '100 MB' },
              { value: '200', label: '200 MB' },
              { value: '500', label: '500 MB' },
            ]}
          />
        </SettingRow>

        <SettingRow
          label="离线快照配图缓存"
          description={
            offlineMediaStats
              ? `已缓存 ${offlineMediaStats.fileCount} 张配图，占用 ${(offlineMediaStats.totalBytes / (1024 * 1024)).toFixed(2)} MB / ${settings.storage.offlineMediaLimitMb} MB · 已锁存 ${offlineMediaStats.pinnedArticleCount} 篇离线正文。`
              : '查看本地离线配图体积，或清理配图缓存（保留已锁存的离线正文文字）。'
          }
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={clearingOfflineMedia || (offlineMediaStats?.fileCount ?? 0) === 0}
            icon={<Trash2 size={13} />}
            onClick={() => {
              setClearingOfflineMedia(true)
              void getPlatformAdapter()
                .offlineMedia.clear()
                .then(({ deletedFiles, freedBytes, stats }) => {
                  setOfflineMediaStats(stats)
                  onToast(
                    deletedFiles > 0
                      ? `已清理 ${deletedFiles} 张离线配图，释放 ${(freedBytes / (1024 * 1024)).toFixed(2)} MB`
                      : '当前暂无离线配图缓存需要清理',
                  )
                })
                .catch(() => {
                  onToast('清理离线配图失败，请稍后重试')
                })
                .finally(() => {
                  setClearingOfflineMedia(false)
                })
            }}
          >
            {clearingOfflineMedia ? '正在清理…' : '清理离线配图'}
          </EditorialButton>
        </SettingRow>

        <SettingRow label="本地热点重算" description="按当前同题聚合灵敏度重新整理近期热点。">
          <ReclusterButton sensitivity={settings.sources.clusterSensitivity} onRefresh={onRefreshBackend} onToast={onToast} />
        </SettingRow>
        <SettingRow
          label="本地全文检索索引"
          description={
            searchIndexStats
              ? `已索引 ${searchIndexStats.totalDocs} 条记录（热点 ${searchIndexStats.byKind.topic} · 信源 ${searchIndexStats.byKind.source} · 正文 ${searchIndexStats.byKind.article} · 收藏 ${searchIndexStats.byKind.saved} · 摘录 ${searchIndexStats.byKind.highlight} · GitHub ${searchIndexStats.byKind.github} · 辩论 ${searchIndexStats.byKind.debate}）。`
              : '查看 SQLite FTS5 trigram 全库检索索引条数，或在异常时一键重建索引。'
          }
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={rebuildingSearchIndex}
            icon={<RefreshCw size={13} />}
            onClick={() => {
              setRebuildingSearchIndex(true)
              void getPlatformAdapter()
                .search.rebuild()
                .then((stats) => {
                  setSearchIndexStats(stats)
                  onToast(`检索索引已重建，共收录 ${stats.totalDocs} 条本地记录`)
                })
                .catch(() => {
                  onToast('重建检索索引失败，请稍后重试')
                })
                .finally(() => {
                  setRebuildingSearchIndex(false)
                })
            }}
          >
            {rebuildingSearchIndex ? '正在重建…' : '重建检索索引'}
          </EditorialButton>
        </SettingRow>
      </section>

      <section aria-label="动画与显示效果">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          动画与显示效果
        </h2>

        <SettingRow
          label="减弱界面动画"
          description="关闭位移与缩放过渡，仅保留轻量的颜色和状态反馈。"
          modified={settings.motion.mode !== DEFAULT_SETTINGS.motion.mode}
          onReset={() =>
            updateSettings((prev) => ({
              ...prev,
              motion: { mode: DEFAULT_SETTINGS.motion.mode },
            }))
          }
        >
          <SegmentedControl
            ariaLabel="减弱界面动画"
            value={settings.motion.mode}
            onChange={(mode) =>
              updateSettings((prev) => ({
                ...prev,
                motion: { mode },
              }))
            }
            options={[
              { value: 'system', label: '跟随系统' },
              { value: 'off', label: '强制减弱' },
            ]}
          />
        </SettingRow>
      </section>

      <section aria-label="配置备份与恢复">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          配置备份与恢复
        </h2>

        <SettingRow
          label="导出 / 导入配置"
          description="导出时会自动移除所有 API 密钥；导入前会校验文件格式，失败不影响当前配置。"
        >
          <div className="flex flex-col items-end gap-1.5">
            <GlassButtonGroup
              aria-label="配置导入导出操作"
              material="clear"
              size="sm"
              tint={0.55}
            >
              <GlassButtonGroupItem onClick={handleExportConfig}>
                <Download size={13} />
                <span>导出配置</span>
              </GlassButtonGroupItem>
              <GlassButtonGroupSeparator />
              <GlassButtonGroupItem onClick={() => fileInputRef.current?.click()}>
                <Upload size={13} />
                <span>导入配置</span>
              </GlassButtonGroupItem>
            </GlassButtonGroup>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(ev) => {
                void handleImportFile(ev.target.files?.[0])
                ev.target.value = ''
              }}
            />
            {importError && <div className="gn-meta text-[var(--vermilion)]">{importError}</div>}
          </div>
        </SettingRow>

        <SettingRow
          label="全量工作台备份与恢复"
          description="将设置、工作台关注与收藏、RSS 订阅、研判记录、GitHub 追踪、已读状态、高亮批注、阅读进度与每日速览打包为单文件（v4 含用户关联证据，兼容 v1–v3；绝不含 API 密钥、网页登录 Cookie 或离线正文和图片）；恢复前会自动创建本地回滚快照并重建检索索引。"
        >
          <div className="flex flex-col items-end gap-2">
            {!confirmFullRestore ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={backupBusy !== null}
                  icon={<Download size={13} />}
                  onClick={() => {
                    const backupApi = getPlatformAdapter().desktop?.backup
                    if (!backupApi) {
                      onToast('全量工作台备份仅在桌面客户端可用')
                      return
                    }
                    setFullBackupError(null)
                    setBackupBusy('export')
                    void backupApi
                      .exportFile()
                      .then((res) => {
                        if (res.canceled) return
                        if (!res.ok) {
                          setFullBackupError(res.error ?? '导出全量备份失败')
                          return
                        }
                        onToast('全量工作台备份已导出（不含任何密钥与登录凭据）')
                      })
                      .catch(() => {
                        setFullBackupError('导出全量备份时发生异常，请稍后重试')
                      })
                      .finally(() => {
                        setBackupBusy(null)
                      })
                  }}
                >
                  {backupBusy === 'export' ? '正在导出…' : '导出全量工作台备份'}
                </EditorialButton>

                <EditorialButton
                  variant="secondary"
                  size="sm"
                  disabled={backupBusy !== null}
                  icon={<Upload size={13} />}
                  onClick={() => {
                    setFullBackupError(null)
                    setConfirmFullRestore(true)
                  }}
                >
                  从全量备份恢复
                </EditorialButton>
              </div>
            ) : (
              <div className="flex flex-col items-end gap-1.5">
                <span className="gn-meta text-right text-[var(--ink-muted)]">
                  将校验备份并覆盖当前工作台数据，恢复前会自动保存本地回滚快照（不含密钥）。
                </span>
                <div className="flex items-center gap-2">
                  <EditorialButton
                    variant="danger"
                    size="sm"
                    disabled={backupBusy !== null}
                    onClick={() => {
                      const backupApi = getPlatformAdapter().desktop?.backup
                      if (!backupApi) {
                        setConfirmFullRestore(false)
                        onToast('全量工作台恢复仅在桌面客户端可用')
                        return
                      }
                      setFullBackupError(null)
                      setBackupBusy('import')
                      void backupApi
                        .importFile()
                        .then((res) => {
                          setConfirmFullRestore(false)
                          if (res.canceled) return
                          if (!res.ok) {
                            setFullBackupError(
                              res.error ??
                                (res.rolledBack
                                  ? '恢复失败，已自动从本地快照回滚'
                                  : '恢复失败，当前数据未受影响'),
                            )
                            return
                          }
                          setRestoredResult(res)
                          onToast('全量工作台备份已恢复，请重载应用使新数据生效')
                        })
                        .catch(() => {
                          setConfirmFullRestore(false)
                          setFullBackupError('恢复备份时发生异常，请稍后重试')
                        })
                        .finally(() => {
                          setBackupBusy(null)
                        })
                    }}
                  >
                    {backupBusy === 'import' ? '正在校验并恢复…' : '确认选择备份文件恢复'}
                  </EditorialButton>
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    disabled={backupBusy !== null}
                    onClick={() => setConfirmFullRestore(false)}
                  >
                    取消
                  </EditorialButton>
                </div>
              </div>
            )}

            {fullBackupError && (
              <div className="gn-meta text-right text-[var(--vermilion)]">{fullBackupError}</div>
            )}

            {restoredResult?.ok && (
              <div className="flex flex-wrap items-center justify-end gap-2 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5">
                <span className="gn-meta text-[var(--accent)]">
                  已恢复工作台数据（订阅 {restoredResult.counts?.feeds ?? 0} · 研判{' '}
                  {restoredResult.counts?.debateRuns ?? 0} · 仓库{' '}
                  {restoredResult.counts?.githubTrackedRepos ?? 0} · 已读{' '}
                  {restoredResult.counts?.readItems ?? 0}）
                </span>
                <EditorialButton
                  variant="primary"
                  size="sm"
                  icon={<RotateCw size={13} />}
                  onClick={() => {
                    const desktop = getPlatformAdapter().desktop
                    if (desktop?.relaunchApp) {
                      void desktop.relaunchApp()
                    } else {
                      window.location.reload()
                    }
                  }}
                >
                  立即重载工作台
                </EditorialButton>
              </div>
            )}
          </div>
        </SettingRow>
      </section>

      <section aria-label="运行环境与诊断">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          运行环境与诊断
        </h2>

        <SettingRow
          label={`GlassNews v${meta?.appVersion ?? '0.1.0'} · MIT 开源协议`}
          description={`存储方式：${
            storageBackend === 'electron-ipc'
              ? `本机配置已启用（${meta?.safeStorageAvailable ? '系统钥匙串加密可用' : '系统钥匙串加密不可用'}）`
              : '浏览器预览存储'
          }`}
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Copy size={13} />}
            onClick={() => void handleCopyDiagnostics()}
          >
            复制诊断信息
          </EditorialButton>
        </SettingRow>

        <SettingRow
          label={`本地翻译缓存（当前 ${cachedTranslationCount} 条）`}
          description="已翻译的外文新闻条目缓存在本机，二次查看零消耗；清空后不影响已保存密钥与议题数据。"
        >
          <EditorialButton
            variant="secondary"
            size="sm"
            disabled={cachedTranslationCount === 0}
            icon={<Trash2 size={13} />}
            onClick={() => {
              void clearTranslationCache().then(() => {
                onToast('已清空本地翻译缓存')
              })
            }}
          >
            清空翻译缓存
          </EditorialButton>
        </SettingRow>
      </section>

      <section aria-label="危险操作与重置">
        <h2 className="gn-caption border-b border-[var(--vermilion-border)] pb-1.5 font-semibold text-[var(--vermilion)]">
          重置与密钥清理
        </h2>

        <div>
          <SettingRow
            label="清除所有已保存密钥"
            description={`当前已保存 ${credentialCount} 组密钥。此操作仅清空本地密钥存储，不影响排版与信源设置。`}
          >
            {!confirmClearKeys ? (
              <EditorialButton
                variant="danger"
                size="sm"
                disabled={credentialCount === 0}
                icon={<ShieldOff size={13} />}
                onClick={() => setConfirmClearKeys(true)}
              >
                清除所有密钥
              </EditorialButton>
            ) : (
              <div className="flex items-center gap-2">
                <EditorialButton
                  variant="danger"
                  size="sm"
                  onClick={() => {
                    void clearAllCredentials()
                    setConfirmClearKeys(false)
                    onToast('已清除所有已保存密钥')
                  }}
                >
                  确认永久清除
                </EditorialButton>
                <EditorialButton
                  variant="secondary"
                  size="sm"
                  onClick={() => setConfirmClearKeys(false)}
                >
                  取消
                </EditorialButton>
              </div>
            )}
          </SettingRow>

          <SettingRow
            label="恢复全部默认设置"
            description="将全部外观、阅读、导出、模型配置、信源与快捷键还原为出厂默认（保留本地已保存密钥）。"
          >
            <div className="w-[270px] max-w-full">
              <GlassSlideToConfirm
                size="sm"
                fillClassName="bg-[var(--vermilion)] text-[var(--surface)]"
                pendingLabel="还原中…"
                successLabel="已恢复默认"
                resetAfter={1200}
                onConfirm={async () => {
                  await resetAllSettings()
                  onToast('已恢复全部默认设置（本地密钥已保留）')
                }}
              >
                滑动确认 · 恢复全部默认设置
              </GlassSlideToConfirm>
            </div>
          </SettingRow>
        </div>
      </section>
    </div>
  )
}
