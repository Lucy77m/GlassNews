import { useState } from 'react'
import { Activity, ShieldAlert, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCategory } from '@/contracts/glassnews'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import { DEFAULT_CN_RSS_PRESETS, DEFAULT_GLOBAL_RSS_PRESETS, DEFAULT_SETTINGS, isValidHttpUrl } from '@/settings/defaults'
import { CN_ADAPTER_CATALOG, GLOBAL_ADAPTER_CATALOG, type RssPreset, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SegmentedControl } from '../controls/SegmentedControl'
import { SettingRow } from '../SettingRow'
import { GitHubPatSettings } from './GitHubPatSettings'
import { AdapterCatalogPanel } from './sources/AdapterCatalogPanel'
import { CustomRssAndToolsPanel } from './sources/CustomRssAndToolsPanel'
import { RssPresetPanel } from './sources/RssPresetPanel'
import { SourceHealthCheckupPanel, useSourceHealth } from './sources/SourceHealthCheckupPanel'
import { SourceConnectivityDialog } from './sources/SourceConnectivityDialog'
import { SourcePacksPanel } from './sources/SourcePacksPanel'
import { useI18n } from '@/i18n/useI18n'

type PresetTargetField = 'cnRssPresets' | 'globalRssPresets'
const EMPTY_ADAPTERS: SourceAdapterStatus[] = []
export function SourcesSection({
  settings,
  adapterStatuses = EMPTY_ADAPTERS,
  syncingAll = false,
  syncingAdapterId = null,
  onSyncAll,
  onSyncAdapter,
  onSwitchNetworkMode,
  onSyncFeeds,
  syncingFeeds,
  syncStatuses,
  onToast,
  onRefresh,
}: {
  settings: SettingsV1
  adapterStatuses?: SourceAdapterStatus[]
  syncingAll?: boolean
  syncingAdapterId?: Platform | null
  onSyncAll?: () => void
  onSyncAdapter?: (id: Platform) => void
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  onSyncFeeds: () => void
  syncingFeeds: boolean
  syncStatuses: BackendSyncStatus[]
  onToast: (message: string) => void
  onRefresh?: () => Promise<unknown>
}) {
  const { t } = useI18n()
  const s = settings.sources
  const [category, setCategory] = useState<TopicCategory>('all')
  const [connectivityOpen, setConnectivityOpen] = useState(false)
  const distribution = [
    ...[...CN_ADAPTER_CATALOG, ...GLOBAL_ADAPTER_CATALOG].map(a => ({
      category: a.defaultCategory, enabled: s.enabledAdapters[a.id] ?? a.defaultEnabled,
    })),
    ...s.cnRssPresets, ...s.globalRssPresets,
  ]
  const ds = DEFAULT_SETTINGS.sources
  const togglePreset = (field: PresetTargetField, presetId: string, enabled: boolean) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: prev.sources[field].map((item) =>
          item.id === presetId ? { ...item, enabled } : item,
        ),
      },
    }))
  }

  const addPreset = (
    field: PresetTargetField,
    rawLabel: string,
    rawUrl: string,
    category: Exclude<TopicCategory, 'all'>,
  ): string | null => {
    const label = rawLabel.trim().slice(0, 48)
    const url = rawUrl.trim()
    if (s[field].length >= 80) return '每个预设包最多 80 个媒体'
    if (!label) return '请填写媒体名称'
    if (!isValidHttpUrl(url)) return '请输入合法的 http:// 或 https:// RSS 地址'
    if (s[field].some((item) => item.url === url)) return '该官方 RSS 预设已存在'
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: [
          ...prev.sources[field],
          {
            id: `preset-${Date.now()}`,
            label,
            url,
            category,
            enabled: true,
          },
        ],
      },
    }))
    return null
  }

  const removePreset = (field: PresetTargetField, presetId: string) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: prev.sources[field].filter((item) => item.id !== presetId),
      },
    }))
  }

  const resetPresets = (field: PresetTargetField, fallbackList: RssPreset[]) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: fallbackList.map((item) => ({ ...item })),
      },
    }))
  }
  const enabledCnAdapterCount = CN_ADAPTER_CATALOG.filter(
    (item) => s.enabledAdapters[item.id] ?? item.defaultEnabled,
  ).length

  const { health, probing, runProbe, disableFailures, failedCount, canProbe } = useSourceHealth({
    sources: s, adapterStatuses, syncStatuses, onToast, onRefresh,
  })
  const onProbeFeed = canProbe ? (url: string) => {
    void runProbe({ scope: 'single', targetType: 'rss', feedUrl: url })
  } : undefined

  return (
    <div className="space-y-7">
      <div className="gn-caption flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 leading-[1.6] text-[var(--ink-muted)]">
        <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" />
        <div>
          <strong className="font-semibold text-[var(--ink)]">双网络模式 · 零密钥可用：</strong>
          默认启用 {enabledCnAdapterCount} 个国内直连核心源（共 {CN_ADAPTER_CATALOG.length} 个已验证）；切换至「全球全源」后自动叠加 Hacker News、GitHub Trending、Anthropic News、Product Hunt 与海外官方 RSS 并自动识别中英同题温差。不内建微博/X 登录墙爬虫，X 可通过下方外部 RSSHub 地址或常用路由模板拼装。
        </div>
      </div>

      <GitHubPatSettings />
      <div role="group" aria-label="信源分类分布" className="flex flex-wrap gap-2">
        <span className="gn-meta py-1">已启用 / 总数</span>
        {(Object.keys(CATEGORY_LABELS) as TopicCategory[]).map(id => {
          const rows = distribution.filter(row => id === 'all' || row.category === id)
          return <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)}
            className="gn-meta cursor-pointer rounded border border-[var(--rule)] px-2 py-1 aria-pressed:bg-[var(--accent-soft)]">
            {CATEGORY_LABELS[id]} {rows.filter(r => r.enabled).length}/{rows.length}
          </button>
        })}
      </div>
      <section aria-label="网络模式">
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">
          网络模式与访问策略
        </h2>

        <div>
          <SettingRow
            label="当前网络模式"
            description={
              s.networkMode === 'cn-direct'
                ? `纯国内直连：无需代理，当前启用 ${enabledCnAdapterCount} 个国内公开源，稳定低延迟。`
                : '全球全源模式：并发拉取国内源、Hacker News / GitHub Trending / Anthropic / Product Hunt 及海外官方公开 RSS，并自动识别中英同题温差。'
            }
            modified={s.networkMode !== ds.networkMode}
            onReset={() => {
              if (onSwitchNetworkMode) {
                onSwitchNetworkMode(ds.networkMode)
              } else {
                updateSettings((prev) => ({
                  ...prev,
                  sources: { ...prev.sources, networkMode: ds.networkMode },
                }))
              }
            }}
          >
            <SegmentedControl<NetworkMode>
              ariaLabel="网络模式"
              value={s.networkMode}
              onChange={(networkMode) => {
                if (onSwitchNetworkMode) {
                  onSwitchNetworkMode(networkMode)
                } else {
                  updateSettings((prev) => ({
                    ...prev,
                    sources: { ...prev.sources, networkMode },
                  }))
                }
              }}
              options={[
                { value: 'cn-direct', label: '纯国内直连' },
                { value: 'global', label: '全球全源' },
              ]}
            />
          </SettingRow>

        </div>
      </section>

      <SourcePacksPanel
        settings={settings}
        adapterStatuses={adapterStatuses}
        onSwitchNetworkMode={onSwitchNetworkMode}
        onToast={onToast}
      />

      <SourceHealthCheckupPanel health={health} probing={probing} canProbe={canProbe}
        failedCount={failedCount} onDisableFailures={disableFailures} onProbe={runProbe} />
      <div className="flex justify-end">
        <EditorialButton variant="secondary" size="sm" icon={<Activity size={13} />}
          onClick={() => setConnectivityOpen(true)} disabled={!canProbe}>
          {t('connectivity.open')}
        </EditorialButton>
      </div>
      {connectivityOpen && (
        <SourceConnectivityDialog settings={settings} onClose={() => setConnectivityOpen(false)} onToast={onToast} />
      )}
      <AdapterCatalogPanel s={s} category={category} adapterStatuses={adapterStatuses}
        syncingAll={syncingAll} syncingAdapterId={syncingAdapterId} onSyncAll={onSyncAll}
        onSyncAdapter={onSyncAdapter} onSwitchNetworkMode={onSwitchNetworkMode} probing={probing}
        onProbe={canProbe ? (adapterId) => void runProbe({ scope: 'single', targetType: 'adapter', adapterId }) : undefined} />
      <RssPresetPanel
        ariaLabel="国内精选与 AI 官方 RSS 预设"
        title="国内精选与 AI 官方 RSS 预设（国内直连同步）"
        emptyHint="已清空国内精选 RSS 预设，可随时点击右上角「恢复默认预设」。"
        namePlaceholder="媒体名称，如：爱范儿"
        presets={s.cnRssPresets.filter(p => category === 'all' || p.category === category)}
        syncStatuses={syncStatuses}
        onProbe={onProbeFeed}
        probing={probing}
        onToggle={(id, enabled) => togglePreset('cnRssPresets', id, enabled)}
        onAdd={(label, url, category) => addPreset('cnRssPresets', label, url, category)}
        onRemove={(id) => removePreset('cnRssPresets', id)}
        onReset={() => resetPresets('cnRssPresets', DEFAULT_CN_RSS_PRESETS)}
      />

      <RssPresetPanel
        ariaLabel="海外主流官方公开 RSS 预设"
        title="海外与全球 AI 官方 RSS 预设（全球模式同步）"
        emptyHint="已清空海外官方 RSS 预设，可随时点击右上角「恢复默认预设」。"
        namePlaceholder="媒体名称，如：OpenAI News"
        presets={s.globalRssPresets.filter(p => category === 'all' || p.category === category)}
        syncStatuses={syncStatuses}
        onProbe={onProbeFeed}
        probing={probing}
        onToggle={(id, enabled) => togglePreset('globalRssPresets', id, enabled)}
        onAdd={(label, url, category) => addPreset('globalRssPresets', label, url, category)}
        onRemove={(id) => removePreset('globalRssPresets', id)}
        onReset={() => resetPresets('globalRssPresets', DEFAULT_GLOBAL_RSS_PRESETS)}
      />

      <CustomRssAndToolsPanel settings={settings} onSyncFeeds={onSyncFeeds} syncingFeeds={syncingFeeds}
        syncStatuses={syncStatuses} onToast={onToast} onRefresh={onRefresh} probing={probing} onProbe={onProbeFeed} />
    </div>
  )
}
