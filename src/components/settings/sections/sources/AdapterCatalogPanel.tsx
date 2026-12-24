import { Globe, RefreshCw, Wifi } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { Platform, TopicCategory } from '@/contracts/glassnews'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import { CN_ADAPTER_CATALOG, GLOBAL_ADAPTER_CATALOG, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { EditorialToggle } from '../../controls/EditorialToggle'
import { SourceHealthDetails } from './SourceHealthCheckupPanel'
import { useI18n } from '@/i18n/useI18n'

export function AdapterCatalogPanel({
  s, category, adapterStatuses, syncingAll, syncingAdapterId, onSyncAll, onSyncAdapter, onSwitchNetworkMode, onProbe, probing,
}: {
  s: SettingsV1['sources']
  category: TopicCategory
  adapterStatuses: SourceAdapterStatus[]
  syncingAll: boolean
  syncingAdapterId: Platform | null
  onSyncAll?: () => void
  onSyncAdapter?: (id: Platform) => void
  onSwitchNetworkMode?: (mode: SettingsV1['sources']['networkMode']) => void
  onProbe?: (platform: Platform) => void
  probing: boolean
}) {
  const { t, locale } = useI18n()
  const enabledCnAdapterCount = CN_ADAPTER_CATALOG.filter(
    (item) => s.enabledAdapters[item.id] ?? item.defaultEnabled,
  ).length
  const statusMap = new Map(adapterStatuses.map((item) => [item.adapterId, item]))

  const toggleAdapter = (adapterId: Platform, value: boolean) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        enabledAdapters: {
          ...prev.sources.enabledAdapters,
          [adapterId]: value,
        },
      },
    }))
  }
  return (
    <>
      <section aria-label={t('settings.domesticDirectConnectionToPublic')} className="overflow-visible">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
          <div className="flex items-center gap-2">
            <Wifi size={14} className="text-[var(--pine)]" aria-hidden />
            <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('settings.domesticDirectConnectionFreeOpen')}{CN_ADAPTER_CATALOG.length}{' '}{t('settings.verified')}{' '}{enabledCnAdapterCount}{' '}{t('settings.enabled')}</h2>
          </div>
          {onSyncAll && (
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} className={syncingAll ? 'animate-spin' : undefined} />}
              onClick={onSyncAll}
              disabled={syncingAll}
            >
              {syncingAll ? t('settings.syncing') : t('settings.syncAllNow')}
            </EditorialButton>
          )}
        </div>

        <div className="gn-panel mt-3 divide-y divide-[var(--rule)] overflow-visible px-4">
          {CN_ADAPTER_CATALOG.filter(a => category === 'all' || a.defaultCategory === category).map((adapter) => {
            const enabled = s.enabledAdapters[adapter.id] ?? adapter.defaultEnabled
            const status = statusMap.get(adapter.id)
            const isSyncingOne = syncingAdapterId === adapter.id
            const hasError = Boolean(status?.lastError)
            const count = status?.itemCount ?? 0
            return (
              <div
                key={adapter.id}
                className="flex flex-wrap items-center justify-between gap-3 overflow-visible py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="gn-caption font-semibold text-[var(--ink)]">
                      {adapter.label}
                    </span>
                    <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-subtle)]">
                      {CATEGORY_LABELS[adapter.defaultCategory]}
                    </span>
                    <span
                      className={cn(
                        'gn-meta rounded-[var(--r-xs)] px-1.5 py-0.5',
                        adapter.hasFullText
                          ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                      )}
                    >
                      {adapter.hasFullText ? t('settings.fullTextIntensiveReading') : t('settings.hotListIntroduction')}
                    </span>
                    <span className="gn-meta text-[var(--ink-subtle)]">
                      {adapter.defaultEnabled ? t('settings.coreDefault') : t('settings.extensionOptional')}
                    </span>
                  </div>
                  <SourceHealthDetails status={status} />
                  <div className="gn-meta mt-0.5 text-[var(--ink-subtle)] tabular-nums">
                    {hasError ? (
                      <span className="text-[var(--vermilion)]">{t('settings.recentSyncFailed')}{' '}{status?.lastError}
                      </span>
                    ) : status?.lastSyncedAt ? (
                      <span>{t('settings.alreadyInStock')}{' '}{count}{' '}{t('settings.articleUpdatedOn')}{' '}
                        {new Date(status.lastSyncedAt).toLocaleTimeString(locale, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    ) : (
                      <span>{t('settings.waitingForFirstSync')}</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3 overflow-visible">
                  {onSyncAdapter && (
                    <EditorialButton
                      variant="ghost"
                      size="sm"
                      disabled={!enabled || isSyncingOne || syncingAll}
                      icon={<RefreshCw size={14} className={isSyncingOne ? 'animate-spin' : undefined} />}
                      onClick={() => onSyncAdapter(adapter.id)}
                      aria-label={t('settings.singleSourceRefresh', { label: adapter.label })}
                    >
                      {isSyncingOne ? t('settings.refreshing') : t('settings.refresh')}
                    </EditorialButton>
                  )}
                  {onProbe && (
                    <EditorialButton variant="ghost" size="sm" disabled={probing}
                      aria-label={t('settings.speedTest') + adapter.label} onClick={() => onProbe(adapter.id)}>{t('settings.speedTest2')}</EditorialButton>
                  )}
                  <EditorialToggle
                    ariaLabel={t('settings.enable3', { label: adapter.label })}
                    checked={enabled}
                    onChange={(v) => toggleAdapter(adapter.id, v)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </section>

      <section aria-label={t('settings.overseasFreeOpenSource')} className="overflow-visible">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
          <div className="flex items-center gap-2">
            <Globe size={14} className="text-[var(--accent)]" aria-hidden />
            <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('settings.overseasFreeOpenSourceGlobal')}</h2>
          </div>
          {s.networkMode !== 'global' ? (
            <EditorialButton
              variant="secondary"
              size="sm"
              onClick={() => {
                if (onSwitchNetworkMode) {
                  onSwitchNetworkMode('global')
                } else {
                  updateSettings((prev) => ({
                    ...prev,
                    sources: { ...prev.sources, networkMode: 'global' },
                  }))
                }
              }}
            >{t('settings.switchToGlobalSource')}</EditorialButton>
          ) : (
            <span className="gn-meta rounded-[var(--r-xs)] bg-[var(--pine-soft)] px-2 py-0.5 font-medium text-[var(--pine)]">{t('settings.allGlobalSourcesHaveBeen')}</span>
          )}
        </div>

        <div className="gn-panel mt-3 divide-y divide-[var(--rule)] overflow-visible px-4">
          {GLOBAL_ADAPTER_CATALOG.filter(a => category === 'all' || a.defaultCategory === category).map((adapter) => {
            const enabled = s.enabledAdapters[adapter.id] ?? adapter.defaultEnabled
            const status = statusMap.get(adapter.id)
            const isSyncingOne = syncingAdapterId === adapter.id
            const hasError = Boolean(status?.lastError)
            const count = status?.itemCount ?? 0
            return (
              <div
                key={adapter.id}
                className="flex flex-wrap items-center justify-between gap-3 overflow-visible py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="gn-caption font-semibold text-[var(--ink)]">
                      {adapter.label}
                    </span>
                    <span className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-subtle)]">
                      {CATEGORY_LABELS[adapter.defaultCategory]}
                    </span>
                    <span
                      className={cn(
                        'gn-meta rounded-[var(--r-xs)] px-1.5 py-0.5',
                        adapter.hasFullText
                          ? 'bg-[var(--pine-soft)] text-[var(--pine)]'
                          : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                      )}
                    >
                      {adapter.hasFullText ? t('settings.fullTextIntensiveReading') : t('settings.communityList')}
                    </span>
                  </div>
                  <SourceHealthDetails status={status} />
                  <div className="gn-meta mt-0.5 text-[var(--ink-subtle)] tabular-nums">
                    {hasError ? (
                      <span className="text-[var(--vermilion)]">{t('settings.recentSyncFailed')}{' '}{status?.lastError}
                      </span>
                    ) : status?.lastSyncedAt ? (
                      <span>{t('settings.alreadyInStock')}{' '}{count}{' '}{t('settings.articleUpdatedOn')}{' '}
                        {new Date(status.lastSyncedAt).toLocaleTimeString(locale, {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    ) : s.networkMode === 'global' ? (
                      <span>{t('settings.waitingForTheFirstGlobal')}</span>
                    ) : (
                      <span>{t('settings.currentlyItIsPurelyDomestic')}</span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3 overflow-visible">
                  {onSyncAdapter && s.networkMode === 'global' && (
                    <EditorialButton
                      variant="ghost"
                      size="sm"
                      disabled={!enabled || isSyncingOne || syncingAll}
                      icon={<RefreshCw size={14} className={isSyncingOne ? 'animate-spin' : undefined} />}
                      onClick={() => onSyncAdapter(adapter.id)}
                      aria-label={t('settings.singleSourceRefresh', { label: adapter.label })}
                    >
                      {isSyncingOne ? t('settings.refreshing') : t('settings.refresh')}
                    </EditorialButton>
                  )}
                  {onProbe && (
                    <EditorialButton variant="ghost" size="sm" disabled={probing}
                      aria-label={t('settings.speedTest') + adapter.label} onClick={() => onProbe(adapter.id)}>{t('settings.speedTest2')}</EditorialButton>
                  )}
                  <EditorialToggle
                    ariaLabel={t('settings.enable3', { label: adapter.label })}
                    checked={enabled}
                    onChange={(v) => toggleAdapter(adapter.id, v)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </section>
    </>
  )
}
