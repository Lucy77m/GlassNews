import { useState } from 'react'
import { Activity, ShieldAlert } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCategory } from '@/contracts/glassnews'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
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
import { SourceDirectoryPanel } from './sources/SourceDirectoryPanel'
import { FeedDiscoveryPanel } from './sources/FeedDiscoveryPanel'
import { SourceQualityPanel } from './sources/SourceQualityPanel'
import { FeedSyncOpmlPanel } from './r21/R21SourcesPanels'
import { getR21Bridge } from '@/platform/r21-bridge'
import { SearchWatchPanel } from './sources/SearchWatchPanel'
import { WebWatchPickerModal } from './sources/WebWatchPickerModal'
import { SourcesAccordionGroup } from './sources/SourcesAccordionGroup'
import { useSourcesAccordion } from './sources/useSourcesAccordion'
import type { SettingsFocusAnchor } from '../useSettingsFocusAnchor'
import { useI18n } from '@/i18n/useI18n'
import { getPlatformAdapter } from '@/platform'
import { PersonalCurationRulesPanel } from './sources/PersonalCurationRulesPanel'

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
  focusAnchor,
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
  focusAnchor?: SettingsFocusAnchor
}) {
  const { t } = useI18n()
  const s = settings.sources
  const [category, setCategory] = useState<TopicCategory>('all')
  const [connectivityOpen, setConnectivityOpen] = useState(false)
  const [webWatchOpen, setWebWatchOpen] = useState(false)
  const [discoverSeedUrl, setDiscoverSeedUrl] = useState('')
  const { openGroups, toggleGroup } = useSourcesAccordion(focusAnchor)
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
    if (s[field].length >= 80) return t('settings.upTo80MediaPer')
    if (!label) return t('settings.pleaseFillInTheMedia')
    if (!isValidHttpUrl(url)) return t('settings.pleaseEnterAValidHttp3')
    if (s[field].some((item) => item.url === url)) return t('settings.thisOfficialRssPresetAlready')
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
    <div className="space-y-5">
      <div className="gn-caption flex items-start gap-2.5 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 leading-[1.6] text-[var(--ink-muted)]">
        <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[var(--accent)]" />
        <div>
          <strong className="font-semibold text-[var(--ink)]">{t('settings.dualNetworkModeZeroKeys')}</strong>{t('settings.enabledByDefault')}{' '}{enabledCnAdapterCount}{' '}{t('settings.domesticDirectlyConnectedCoreSources')}{' '}{CN_ADAPTER_CATALOG.length}{' '}{t('settings.verifiedAfterSwitchingToGlobal')}</div>
      </div>

      <div role="group" aria-label={t('settings.sourceClassificationDistribution')} className="flex flex-wrap gap-2">
        <span className="gn-meta py-1">{t('settings.enabledTotal')}</span>
        {(Object.keys(CATEGORY_LABELS) as TopicCategory[]).map(id => {
          const rows = distribution.filter(row => id === 'all' || row.category === id)
          return <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)}
            className="gn-meta cursor-pointer rounded border border-[var(--rule)] px-2 py-1 aria-pressed:bg-[var(--accent-soft)]">
            {CATEGORY_LABELS[id]} {rows.filter(r => r.enabled).length}/{rows.length}
          </button>
        })}
      </div>
      <section data-settings-anchor="sources-network" aria-label={t('settings.networkMode')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.networkModeAndAccessPolicy')}</h2>
        <div>
          <SettingRow
            label={t('settings.currentNetworkMode')}
            description={
              s.networkMode === 'cn-direct'
                ? t('settings.pureDomesticDirectConnectionNo', { enabledCnAdapterCount })
                : t('settings.globalAllSourceModeConcurrently')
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
              ariaLabel={t('settings.networkMode')}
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
                { value: 'cn-direct', label: t('settings.pureDomesticDirectConnection') },
                { value: 'global', label: t('settings.globalSource') },
              ]}
            />
          </SettingRow>
        </div>
      </section>

      <SourcesAccordionGroup groupId="discovery" title={t('r23.sources.groupDiscovery')} description={t('r23.sources.groupDiscoveryDesc')}
        open={openGroups.discovery} onToggle={() => toggleGroup('discovery')}>
        <div data-settings-anchor="sources-packs"><SourcePacksPanel settings={settings} adapterStatuses={adapterStatuses} onSwitchNetworkMode={onSwitchNetworkMode} onToast={onToast}
          probing={probing} onProbe={canProbe ? (request) => void runProbe(request) : undefined} /></div>
        <div data-settings-anchor="sources-directory"><SourceDirectoryPanel settings={settings} onToast={onToast} /></div>
        <div data-settings-anchor="sources-discovery">
          <FeedDiscoveryPanel key={discoverSeedUrl || 'default'} settings={settings} initialUrl={discoverSeedUrl} onToast={onToast} />
        </div>
      </SourcesAccordionGroup>

      <SourcesAccordionGroup groupId="platforms" title={t('r23.sources.groupPlatforms')} description={t('r23.sources.groupPlatformsDesc')}
        open={openGroups.platforms} onToggle={() => toggleGroup('platforms')}>
        <div data-settings-anchor="sources-platforms" className="space-y-6">
          <AdapterCatalogPanel s={s} category={category} adapterStatuses={adapterStatuses}
            syncingAll={syncingAll} syncingAdapterId={syncingAdapterId} onSyncAll={onSyncAll}
            onSyncAdapter={onSyncAdapter} onSwitchNetworkMode={onSwitchNetworkMode} probing={probing}
            onProbe={canProbe ? (adapterId) => void runProbe({ scope: 'single', targetType: 'adapter', adapterId }) : undefined} />
          <RssPresetPanel ariaLabel={t('settings.domesticSelectionAndAiOfficial')} title={t('settings.domesticSelectionAndAiOfficial2')}
            emptyHint={t('settings.theDomesticSelectedRssDefaults')} namePlaceholder={t('settings.mediaNameSuchAsAi')}
            presets={s.cnRssPresets.filter(p => category === 'all' || p.category === category)} syncStatuses={syncStatuses}
            onProbe={onProbeFeed} probing={probing} onToggle={(id, enabled) => togglePreset('cnRssPresets', id, enabled)}
            onAdd={(label, url, c) => addPreset('cnRssPresets', label, url, c)} onRemove={(id) => removePreset('cnRssPresets', id)}
            onReset={() => resetPresets('cnRssPresets', DEFAULT_CN_RSS_PRESETS)} />
          <RssPresetPanel ariaLabel={t('settings.overseasMainstreamOfficialPublicRss')} title={t('settings.overseasAndGlobalAiOfficial')}
            emptyHint={t('settings.theOverseasOfficialRssDefaults')} namePlaceholder={t('settings.mediaNameSuchAsOpenai')}
            presets={s.globalRssPresets.filter(p => category === 'all' || p.category === category)} syncStatuses={syncStatuses}
            onProbe={onProbeFeed} probing={probing} onToggle={(id, enabled) => togglePreset('globalRssPresets', id, enabled)}
            onAdd={(label, url, c) => addPreset('globalRssPresets', label, url, c)} onRemove={(id) => removePreset('globalRssPresets', id)}
            onReset={() => resetPresets('globalRssPresets', DEFAULT_GLOBAL_RSS_PRESETS)} />
          <CustomRssAndToolsPanel settings={settings} onSyncFeeds={onSyncFeeds} syncingFeeds={syncingFeeds}
            syncStatuses={syncStatuses} onToast={onToast} onRefresh={onRefresh} probing={probing} onProbe={onProbeFeed} />
          {getPlatformAdapter().desktop && <PersonalCurationRulesPanel settings={settings} statuses={adapterStatuses} focusAnchor={focusAnchor} />}
        </div>
      </SourcesAccordionGroup>

      <SourcesAccordionGroup groupId="sync" title={t('r23.sources.groupSync')} description={t('r23.sources.groupSyncDesc')}
        open={openGroups.sync} onToggle={() => toggleGroup('sync')}>
        <div data-settings-anchor="sources-github-pat"><GitHubPatSettings /></div>
        <div data-settings-anchor="sources-sync"><FeedSyncOpmlPanel /></div>
        <div data-settings-anchor="sources-web-watch">
          <section aria-label={t('r20.webWatch.title')} className="space-y-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r20.webWatch.title')}</h3>
                <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{t('r20.webWatch.description')}</p>
              </div>
              <EditorialButton variant="secondary" size="sm" onClick={() => setWebWatchOpen(true)}>
                {t('r20.webWatch.openWizard')}
              </EditorialButton>
            </div>
          </section>
        </div>
        <div data-settings-anchor="sources-search-watch"><SearchWatchPanel /></div>
      </SourcesAccordionGroup>

      <SourcesAccordionGroup groupId="health" title={t('r23.sources.groupHealth')} description={t('r23.sources.groupHealthDesc')}
        open={openGroups.health} onToggle={() => toggleGroup('health')}>
        <div data-settings-anchor="sources-health" className="space-y-4">
          <SourceQualityPanel settings={settings} onDiscoverDomain={(url) => setDiscoverSeedUrl(url)} onToast={onToast} />
          <SourceHealthCheckupPanel health={health} probing={probing} canProbe={canProbe}
            failedCount={failedCount} onDisableFailures={disableFailures} onProbe={runProbe} />
          <div className="flex justify-end">
            <EditorialButton variant="secondary" size="sm"
              onClick={async () => {
                const res = await getR21Bridge()?.stats.disableDeadSources()
                if (!res) return
                onToast(res.disabled.length > 0 ? t('r21.sources.disableDeadDone', { count: res.disabled.length }) : t('r21.sources.disableDeadNone'))
              }}>{t('r21.sources.disableDead')}</EditorialButton>
          </div>
          <div className="flex justify-end">
            <EditorialButton variant="secondary" size="sm" icon={<Activity size={13} />}
              onClick={() => setConnectivityOpen(true)} disabled={!canProbe}>
              {t('connectivity.open')}
            </EditorialButton>
          </div>
          {connectivityOpen && (
            <SourceConnectivityDialog settings={settings} onClose={() => setConnectivityOpen(false)} onToast={onToast} />
          )}
        </div>
      </SourcesAccordionGroup>

      <WebWatchPickerModal open={webWatchOpen} onClose={() => setWebWatchOpen(false)} onToast={onToast} />
    </div>
  )
}
