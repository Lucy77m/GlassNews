import { updateSettings } from '@/settings/store'
import { Activity, Archive, BookOpen, CloudDownload, Database, FileText, FolderOpen, Gauge, History, Keyboard, ListTree, MessageSquare, Play, Radio, Settings } from 'lucide-react'
import { SETTINGS_SECTION_I18N_KEYS, type I18nKey } from '@/i18n'
import { resolveSettingsTarget } from '@/components/settings/settings-navigation-map'
import { showToast } from '@/lib/toast-store'
import { getR21Bridge } from '@/platform/r21-bridge'
import type { SettingsTargetId } from '@/settings/schema'
import { openCopilotDrawer } from '@/components/drawers/copilot-open'
import { getBroadsheetAudio } from '@/lib/broadsheet-audio'
import { requestPulseViewMode, requestWeeklyReview } from '@/lib/pulse-view-intent'
import { getProgressBridge } from '@/platform/progress-bridge'
import { requestWatchlistSavedView, requestWatchlistTracks } from '@/lib/watchlist-intent'
import { useI18n } from '@/i18n/useI18n'
import { type CommandItem, type PaletteCommandItemOptions } from './palette-types'

/* i18n-exempt-start: local search synonyms stay Chinese */
const SETTINGS_SECTION_ACTION_KEYS: Array<{ section: SettingsTargetId; label: I18nKey; keywords: string }> = [
  { section: 'appearance', label: 'r23.palette.setting.appearance', keywords: 'settings 设置 外观 纸面 字体 语言 主题 appearance paper theme' },
  { section: 'reading', label: 'r23.palette.setting.reading', keywords: 'settings 设置 阅读 导出 翻译 头版 阅读历史 reading export' },
  { section: 'byok', label: 'r23.palette.setting.byok', keywords: 'settings 设置 模型 密钥 api key 预算 provider byok' },
  { section: 'automation', label: 'r23.palette.setting.automation', keywords: 'settings 设置 自动化 推送 晨报 周报 smtp automation' },
  { section: 'agent', label: 'r23.palette.setting.agent', keywords: 'settings 设置 agent mcp 客户端 prompt 门控' },
  { section: 'sources', label: 'r23.palette.setting.sources', keywords: 'settings 设置 信源 网络 源包 报刊目录 同步 sources' },
  { section: 'shortcuts', label: 'r23.palette.setting.shortcuts', keywords: 'settings 设置 快捷键 键盘 keymap shortcuts' },
  { section: 'diagnostics', label: 'r23.palette.setting.diagnostics', keywords: 'settings 设置 诊断 光学 备份 数据库 diagnostics backup' },
]
/* i18n-exempt-end */

export function toggleCalmReading() {
  updateSettings(prev => ({ ...prev, reading: { ...prev.reading, calmMode: !prev.reading.calmMode } }))
}

export function paletteWorkspace(options: PaletteCommandItemOptions, t: ReturnType<typeof useI18n>['t']): CommandItem[] {
  const {
    query,
    onSelectView,
    onOpenBriefing,
    onOpenSettings,
    onOpenSettingsSection,
    onSelectDossier,
    onOpenHelp,
    onClose,
  } = options
    /* i18n-exempt-start: local full-text search synonym keywords stay Chinese */
    const trimmedQuery = query.trim()
  const openSettingsSection = (section: SettingsTargetId) => {
    onClose()
    if (onOpenSettingsSection) onOpenSettingsSection(section)
    else onOpenSettings()
  }

  const r23ActionItems: CommandItem[] = [
    {
      id: 'action-burst-radar',
      group: 'actions',
      label: t('r23.palette.action.burstRadar'),
      subtitle: t('r23.palette.action.burstRadarSub'),
      keywords: 'radar burst 24h 爆发 热力榜 飙升 雷达',
      icon: Activity,
      run: () => {
        onClose()
        requestPulseViewMode('radar', onSelectView)
      },
    },
    {
      id: 'action-rumor-desk',
      group: 'actions',
      label: t('r23.palette.action.rumorDesk'),
      subtitle: t('r23.palette.action.rumorDeskSub'),
      keywords: 'rumor 风声 传闻 待证 实锤 辟谣 观察室',
      icon: MessageSquare,
      run: () => {
        onClose()
        requestPulseViewMode('rumors', onSelectView)
      },
    },
    {
      id: 'action-entity-archive',
      group: 'actions',
      label: t('r23.palette.action.entityArchive'),
      subtitle: t('r23.palette.action.entityArchiveSub'),
      keywords: 'entity 实体 30天 档案 全景 时间线 温差',
      icon: Archive,
      run: () => {
        onClose()
        requestPulseViewMode('entity-archive', onSelectView)
      },
    },
    ...(getProgressBridge() ? [{
      id: 'action-catch-up',
      group: 'actions' as const,
      label: t('pulse.r16.catchUp'),
      subtitle: t('r41.catchUpHint'),
      keywords: 'catch up since 上次以来 上次看完 变化 回顾',
      icon: History,
      run: () => {
        onClose()
        requestPulseViewMode('catch-up', onSelectView)
      },
    }, {
      id: 'action-tracks',
      group: 'actions' as const,
      label: t('r41.watch.tracks'),
      subtitle: t('r41.watch.tracksHint'),
      keywords: 'tracks 追踪 主线 个人追踪轨 关注',
      icon: ListTree,
      run: () => {
        onClose()
        onSelectView('watchlist')
        requestWatchlistTracks()
      },
    }] : []),
    {
      id: 'action-source-quality',
      group: 'actions',
      label: t('r41.quality.check'),
      subtitle: t('r41.quality.checkHint'),
      keywords: 'quality 信源 质量 体检 评级 停更 可读性',
      icon: Gauge,
      run: () => openSettingsSection('sources'),
    },
    {
      id: 'action-dossiers',
      group: 'actions',
      label: t('r23.palette.action.dossiers'),
      subtitle: t('r23.palette.action.dossiersSub'),
      keywords: 'dossier 选题单 创作台 素材 公众号',
      icon: FolderOpen,
      run: () => {
        onClose()
        if (onSelectDossier) onSelectDossier('')
        else onSelectView('watchlist')
      },
    },
    {
      id: 'action-copilot',
      group: 'actions',
      label: t('r23.palette.action.copilot'),
      subtitle: t('r23.palette.action.copilotSub'),
      keywords: 'copilot 副驾驶 本地 问答 证据 零密钥',
      icon: MessageSquare,
      run: () => {
        onClose()
        openCopilotDrawer(trimmedQuery ? { scopeKind: 'query', query: trimmedQuery } : {})
      },
    },
    {
      id: 'action-audio-play',
      group: 'actions',
      label: t('r23.palette.action.audioPlay'),
      keywords: 'audio tts play pause 听读 播放 暂停 语音',
      icon: Play,
      run: () => {
        onClose()
        const audio = getBroadsheetAudio()
        if (audio.getSnapshot().active) audio.toggle()
      },
    },
    {
      id: 'action-audio-queue',
      group: 'actions',
      label: t('r23.palette.action.audioQueue'),
      subtitle: t('r23.palette.action.audioQueueSub'),
      keywords: 'audio queue 播客 队列 续播 睡眠定时 听读',
      icon: Radio,
      run: () => {
        onClose()
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('gn:open-audio-queue'))
        }
      },
    },
    {
      id: 'action-reading-history',
      group: 'actions',
      label: t('r23.palette.action.readingHistory'),
      subtitle: t('r23.palette.action.readingHistorySub'),
      keywords: 'history reading 最近阅读 阅读历史 收藏 稍后读',
      icon: History,
      run: () => {
        onClose()
        requestWatchlistSavedView('history')
        onSelectView('watchlist')
      },
    },
    ...(getR21Bridge()?.localSync
      ? [
          {
            id: 'action-sync-local',
            group: 'actions' as const,
            label: t('r23.palette.action.syncLocal'),
            subtitle: t('r23.palette.action.syncLocalSub'),
            keywords: 'sync local 同步 跨设备 webdav 文件夹 freshrss miniflux opml',
            icon: CloudDownload,
            run: async () => {
              onClose()
              const bridge = getR21Bridge()
              if (!bridge) return
              try {
                const res = await bridge.localSync.syncNow()
                if (res.ok && res.stats) {
                  showToast(
                    t('r21.localSync.syncDone', {
                      merged: res.stats.mergedEntities,
                      tombstones: res.stats.tombstones,
                    }), 'success',
                  )
                } else {
                  showToast(res.error ?? res.skippedReason ?? t('r21.localSync.syncFailed'), 'error')
                }
              } catch {
                showToast(t('r21.localSync.syncFailed'), 'error')
              }
            },
          },
        ]
      : []),
    ...(onOpenBriefing
      ? [
          {
            id: 'action-weekly-review',
            group: 'actions' as const,
            label: t('r23.palette.action.weekly'),
            keywords: 'weekly 周报 本周 复盘 晨报 briefing',
            icon: BookOpen,
            run: () => {
              onClose()
              requestWeeklyReview(onOpenBriefing)
            },
          },
        ]
      : []),
    {
      id: 'action-directory',
      group: 'actions',
      label: t('r23.palette.action.directory'),
      subtitle: t('r23.palette.action.directorySub'),
      keywords: 'directory 报刊 目录 精选 99 订阅 报刊亭',
      icon: FileText,
      run: () => openSettingsSection('sources'),
    },
    {
      id: 'action-diagnostics-bundle',
      group: 'actions',
      label: t('r23.palette.action.diagnostics'),
      subtitle: t('r23.palette.action.diagnosticsSub'),
      keywords: 'diagnostics 诊断 脱敏 日志 排障 导出',
      icon: Database,
      run: () => openSettingsSection('diagnostics'),
    },
    {
      id: 'action-shortcuts',
      group: 'actions',
      label: t('r23.palette.action.shortcuts'),
      subtitle: t('r23.palette.action.shortcutsSub'),
      keywords: 'shortcuts 快捷键 键盘 速查 help ?',
      icon: Keyboard,
      run: () => {
        onClose()
        onOpenHelp()
      },
    },
    ...SETTINGS_SECTION_ACTION_KEYS.map<CommandItem>((entry) => ({
      id: `action-setting-${entry.section}`,
      group: 'actions',
      label: t(entry.label),
      subtitle: t('r23.settings.jumpTo', { section: t(SETTINGS_SECTION_I18N_KEYS[resolveSettingsTarget(entry.section).section]) }),
      keywords: `settings 设置 ${entry.keywords}`,
      icon: Settings,
      run: () => openSettingsSection(entry.section),
    })),
  ]

    /* i18n-exempt-end */
  return r23ActionItems
}
