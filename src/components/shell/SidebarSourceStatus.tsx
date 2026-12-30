import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncProgress, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode } from '@/contracts/glassnews'
import { sourceHealthState } from '@/core/r29-source-metrics'
import { useI18n } from '@/i18n/useI18n'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { cn } from '@/lib/utils'

export type SidebarSourceStatusProps = {
  collapsed: boolean
  onOpenSourcesSettings: () => void
  networkMode?: NetworkMode
  onToggleNetworkMode?: () => void
  adapterStatuses?: SourceAdapterStatus[]
  syncing?: boolean
  syncProgress?: BackendSyncProgress | null
  probe: LiquidGlassProbe | null
}

const HEALTH_DOT_COLOR = {
  healthy: 'bg-[var(--pine)]',
  warning: 'bg-[var(--amber)]',
  idle: 'bg-[var(--ink-subtle)]',
}

function sourceStatusPresentation(
  networkMode: NetworkMode,
  adapterStatuses: SourceAdapterStatus[],
  syncing: boolean,
  syncProgress: BackendSyncProgress | null,
  probe: LiquidGlassProbe | null,
  t: ReturnType<typeof useI18n>['t'],
) {
  let enabled = 0
  let synced = 0
  let healthy = 0
  for (const item of adapterStatuses) {
    if (!item.enabled) continue
    enabled += 1
    if (item.lastSyncedAt) synced += 1
    if (item.lastSuccessAt && !item.lastError && item.consecutiveFailures === 0) healthy += 1
  }
  const modeLabel = networkMode === 'global' ? t('settings.globalSource') : t('common.domesticDirectConnection')
  const healthState = sourceHealthState(enabled, synced, healthy)
  const healthDetail = t('r29.health.detail', { ok: healthy, total: enabled })
  const sourceDetail = probe && !probe.webgl2 ? healthDetail + ' · ' + t('common.basicRendering') : healthDetail
  if (syncing) {
    const sourceHealthSummary = syncProgress && syncProgress.total > 0
      ? t('settings.syncingWithCount', { completed: Math.min(syncProgress.completed, syncProgress.total), total: syncProgress.total })
      : t('settings.synchronizing')
    return { modeLabel, sourceHealthSummary, healthTone: 'healthy' as const, sourceDetail }
  }
  const healthTone = synced === 0 ? 'idle' : healthState === 'all' ? 'healthy' : 'warning'
  return { modeLabel, sourceHealthSummary: t(`r29.health.${healthState}`), healthTone, sourceDetail } as const
}

function SidebarNetworkMode({
  networkMode, modeLabel, shortLabel, onToggleNetworkMode, syncing,
}: {
  networkMode: NetworkMode
  modeLabel: string
  shortLabel: string
  onToggleNetworkMode?: () => void
  syncing: boolean
}) {
  const { t } = useI18n()
  if (!onToggleNetworkMode) return <span className="shrink-0 font-medium text-[var(--ink-subtle)]">{shortLabel}</span>
  return (
    <EditorialButton
      type="button"
      onClick={onToggleNetworkMode}
      disabled={syncing}
      aria-label={t('common.switchNetworkModeCurrently', { modeLabel })}
      title={
        networkMode === 'global'
          ? t('common.currentGlobalSourcesClickTo')
          : t('common.currentlyDomesticDirectConnectionClick')
      }
      variant="plain" className={cn(
 'gn-meta min-h-7 shrink-0 border px-1.5 py-0.5 font-medium whitespace-nowrap disabled:opacity-60',
 networkMode === 'global'
 ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft-hover)]'
 : 'border-[var(--rule)] bg-[var(--surface)]/80 text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:text-[var(--ink)]',
 )}
    >
      {shortLabel}
    </EditorialButton>
  )
}

export function SidebarSourceStatus({
  collapsed, onOpenSourcesSettings, networkMode = 'cn-direct', onToggleNetworkMode,
  adapterStatuses = [], syncing = false, syncProgress = null, probe,
}: SidebarSourceStatusProps) {
  const { t } = useI18n()
  const { modeLabel, sourceHealthSummary, healthTone, sourceDetail }
    = sourceStatusPresentation(networkMode, adapterStatuses, syncing, syncProgress, probe, t)

  if (collapsed) return (
    <EditorialButton
      type="button"
      onClick={onOpenSourcesSettings}
      aria-label={t('common.sourceAndNetworkStatusClick', { modeLabel, sourceHealthSummary })}
      title={t('common.clickToManageSources', { modeLabel, sourceHealthSummary }) + ' · ' + sourceDetail}
      variant="plain" className="gn-meta flex w-full justify-center px-2 py-2.5 hover:bg-[var(--surface)]/55"
    >
      <span
        className={cn(
          'size-2 rounded-full',
          HEALTH_DOT_COLOR[healthTone],
        )}
      />
    </EditorialButton>
  )
  return (
    <div className="gn-meta flex min-w-0 items-center gap-1 text-[var(--ink-muted)]">
      <EditorialButton
        type="button"
        onClick={onOpenSourcesSettings}
        aria-label={t('common.sourceHealthStatusClickTo', { modeLabel, sourceHealthSummary })}
        title={sourceHealthSummary + ' · ' + t('common.clickToManageSourcesAnd') + ' · ' + sourceDetail}
        variant="plain" className="flex min-h-7 min-w-0 items-center gap-1 px-0.5 py-0.5 text-left hover:bg-[var(--surface)]/65 hover:text-[var(--ink)]"
      >
        <span
          aria-hidden
          className={cn(
            'size-2 shrink-0 rounded-full',
            HEALTH_DOT_COLOR[healthTone],
          )}
        />
        <span className="truncate tabular-nums">{sourceHealthSummary}</span>
      </EditorialButton>
      <SidebarNetworkMode {...{ networkMode, modeLabel, onToggleNetworkMode, syncing }}
        shortLabel={t(networkMode === 'global' ? 'r42.net.global' : 'r42.net.direct')} />
    </div>
  )
}
