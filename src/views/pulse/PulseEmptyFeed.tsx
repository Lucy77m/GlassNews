import { Plus, RefreshCw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassButton } from '@/components/liquid-glass'
import type { BackendSyncProgress, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, TopicCluster } from '@/contracts/glassnews'
import { classifySyncFailure, type SyncFailureCategory } from '@/core/state-honesty-pure'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import type { ActiveCategoryKey } from '@/lib/workspace-filters'

type EmptyFeedProps = {
  clusters: TopicCluster[]
  domainFilter: ActiveCategoryKey
  regionFilter: 'all' | 'cn' | 'en'
  showRegions: boolean
  networkMode: NetworkMode
  syncing: boolean
  syncProgress?: BackendSyncProgress | null
  adapterStatuses: SourceAdapterStatus[]
  clearLabel: string
  onClear: () => void
  onCapture: () => void
  onSyncAll: () => void
  onOpenSourcesSettings: () => void
  onSwitchNetworkMode?: (mode: NetworkMode) => void
}

const FAILURE_KEYS: Record<SyncFailureCategory, I18nKey> = {
  certificate: 'pulse.syncFailCertificate',
  proxy: 'pulse.syncFailProxy',
  timeout: 'pulse.syncFailTimeout',
  auth: 'pulse.syncFailAuth',
  rate_limit: 'pulse.syncFailRateLimit',
  dns: 'pulse.syncFailDns',
  network: 'pulse.syncFailNetwork',
  empty: 'pulse.syncFailEmpty',
  unknown: 'pulse.syncFailUnknown',
}

function failedOverseas({ showRegions, regionFilter, syncing, clusters, adapterStatuses }: EmptyFeedProps) {
  if (!showRegions || regionFilter !== 'en' || syncing) return null
  if (clusters.some(cluster => cluster.sources.some(source => source.region === 'en'))) return null
  const enabled = adapterStatuses.filter(item => item.enabled && item.networkTier === 'global')
  const failed = enabled.filter(item => Boolean(item.lastError) || item.consecutiveFailures > 0)
  return failed.length > 0 ? { failed, total: enabled.length } : null
}

function SyncingFeed({ syncProgress, networkMode }: Pick<EmptyFeedProps, 'syncProgress' | 'networkMode'>) {
  const { t } = useI18n()
  const progress = syncProgress && syncProgress.total > 0
    ? t('settings.syncingWithCount', {
        completed: Math.min(syncProgress.completed, syncProgress.total), total: syncProgress.total,
      })
    : null
  return (
    <div className="mx-auto w-full max-w-[680px] space-y-5" aria-busy="true">
      <div className="gn-caption inline-flex items-center gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-1.5 text-[var(--ink-muted)]">
        <RefreshCw size={14} className="animate-spin text-[var(--accent)]" aria-hidden />
        <span>{progress ?? (networkMode === 'global' ? t('pulse.synchronizingGlobalAllSourceAnd') : t('pulse.directlyConnectingToObtainDomestic'))}</span>
      </div>
      <div className="h-9 w-4/5 animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="h-4 w-full animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="h-4 w-5/6 animate-pulse rounded bg-[var(--surface-subtle)]" />
      <div className="grid grid-cols-2 gap-4 pt-4">
        <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
        <div className="h-24 animate-pulse rounded-[var(--r-md)] bg-[var(--surface-tint)]" />
      </div>
    </div>
  )
}

function OverseasFailure({
  failed, total, onOpenSourcesSettings, onSyncAll, onSwitchNetworkMode,
}: Pick<EmptyFeedProps, 'onOpenSourcesSettings' | 'onSyncAll' | 'onSwitchNetworkMode'> & {
  failed: SourceAdapterStatus[]
  total: number
}) {
  const { t } = useI18n()
  const counts = new Map<SyncFailureCategory, number>()
  for (const adapter of failed) {
    const reason = classifySyncFailure(adapter.lastError, adapter.errorKind)
    counts.set(reason, (counts.get(reason) ?? 0) + 1)
  }
  const reasons = Array.from(counts.entries()).map(([reason, count]) => t(FAILURE_KEYS[reason]) + ' ' + count).join(' · ')
  return (
    <div className="mx-auto w-full max-w-[520px] text-center" data-overseas-failure="">
      <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
        {t('pulse.overseasEmptyTitle', { failed: failed.length, total })}
      </h1>
      <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('pulse.overseasEmptySummary', { reasons })}</p>
      <ul className="gn-meta mx-auto mt-3 max-w-[440px] space-y-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2 text-left text-[var(--ink-muted)]">
        {failed.slice(0, 4).map(adapter => (
          <li key={adapter.adapterId} className="break-words">
            <span className="font-medium text-[var(--ink)]">{adapter.label}</span>
            {' · '}{adapter.lastError ?? t('pulse.syncFailUnknown')}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <EditorialButton variant="secondary" size="md" onClick={onOpenSourcesSettings}>{t('pulse.checkNetworkAndProxy')}</EditorialButton>
        <EditorialButton variant="secondary" size="md" onClick={onSyncAll}>{t('pulse.r17.retry')}</EditorialButton>
        {onSwitchNetworkMode && (
          <EditorialButton variant="ghost" size="md" onClick={() => onSwitchNetworkMode('cn-direct')}>{t('pulse.switchBackToDomesticDirect')}</EditorialButton>
        )}
      </div>
    </div>
  )
}

function FilteredFeed({ clearLabel, onClear, onCapture }: Pick<EmptyFeedProps, 'clearLabel' | 'onClear' | 'onCapture'>) {
  const { t } = useI18n()
  return (
    <div className="max-w-md text-center">
      <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.thereAreCurrentlyNoHot2')}</h1>
      <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('pulse.youCanSwitchFilterConditions')}</p>
      <div className="mt-5 flex items-center justify-center gap-3">
        <EditorialButton variant="secondary" size="md" onClick={onClear}>{clearLabel}</EditorialButton>
        <GlassButton size="sm" material="tinted" pull={false} icon={<Plus size={14} />} iconPosition="start"
          onClick={onCapture} className="bg-[var(--accent)] text-[var(--surface)]">{t('modals.importMaterial')}</GlassButton>
      </div>
    </div>
  )
}

function OfflineFeed({ onSyncAll, onCapture }: Pick<EmptyFeedProps, 'onSyncAll' | 'onCapture'>) {
  const { t } = useI18n()
  return (
    <div className="max-w-md text-center">
      <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.currentlyOfflineAndNoLocal')}</h1>
      <p className="gn-body mt-2 text-[var(--ink-muted)]">{t('pulse.pleaseCheckTheNetworkConnection')}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
        <GlassButton size="sm" material="tinted" pull={false} icon={<RefreshCw size={14} />} iconPosition="start"
          onClick={onSyncAll} className="bg-[var(--accent)] text-[var(--surface)]">{t('pulse.reacquireHotspot')}</GlassButton>
        <EditorialButton variant="secondary" size="md" onClick={onCapture}>{t('modals.importMaterial')}</EditorialButton>
      </div>
    </div>
  )
}

function EmptyFeedContents(props: EmptyFeedProps) {
  if (props.syncing && props.clusters.length === 0) return <SyncingFeed networkMode={props.networkMode} syncProgress={props.syncProgress} />
  const failure = failedOverseas(props)
  if (failure) return <OverseasFailure {...failure} onOpenSourcesSettings={props.onOpenSourcesSettings} onSyncAll={props.onSyncAll}
    onSwitchNetworkMode={props.onSwitchNetworkMode} />
  if (props.domainFilter !== 'all' || props.clusters.length > 0) {
    return <FilteredFeed clearLabel={props.clearLabel} onClear={props.onClear} onCapture={props.onCapture} />
  }
  return <OfflineFeed onSyncAll={props.onSyncAll} onCapture={props.onCapture} />
}

export function PulseEmptyFeed(props: EmptyFeedProps) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
      <EmptyFeedContents {...props} />
    </div>
  )
}
