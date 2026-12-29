import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode } from '@/contracts/glassnews'
import { SOURCE_PACKS, isPackSourceDisabled, type SourcePackId } from '@/contracts/desktop-source-packs'
import { updateSettings } from '@/settings/store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'
import type { ProbeAction } from './source-health-probe'

export function SourcePacksPanel({
  settings,
  adapterStatuses = [],
  onSwitchNetworkMode,
  onToast,
  onProbe,
  probing = false,
}: {
  settings: SettingsV1
  adapterStatuses?: SourceAdapterStatus[]
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  onToast?: ToastFn
  onProbe?: (request: ProbeAction) => void
  probing?: boolean
}) {
  const { t } = useI18n()
  const sources = settings.sources
  const isGlobal = sources.networkMode === 'global'
  const disabledSources = sources.disabledPackSources ?? []

  const togglePack = (packId: SourcePackId, enabled: boolean) => {
    const pack = SOURCE_PACKS.find((item) => item.id === packId)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        enabledSourcePacks: { ...(prev.sources.enabledSourcePacks ?? {}), [packId]: enabled },
      },
    }))
    if (!enabled) {
      onToast?.(t('settings.professionalSourcePackageClosed'), 'success')
    } else {
      onToast?.(pack?.networkMode === 'cn-direct' ? t('r22.packs.enabledCnToast') : t('r22.packs.enabledGlobalToast'), 'success')
    }
  }

  const togglePackSource = (sourceId: string, enabled: boolean) => {
    updateSettings((prev) => {
      const current = prev.sources.disabledPackSources ?? []
      const next = enabled
        ? current.filter((id) => id !== sourceId)
        : Array.from(new Set([...current, sourceId]))
      return { ...prev, sources: { ...prev.sources, disabledPackSources: next } }
    })
  }

  const switchToGlobal = () => {
    if (onSwitchNetworkMode) onSwitchNetworkMode('global')
    else updateSettings((prev) => ({ ...prev, sources: { ...prev.sources, networkMode: 'global' } }))
  }

  return (
    <section aria-label={t('settings.professionalInformationSourcePackage')} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule-strong)] pb-1.5">
        <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('settings.professionalIntelligenceSourcePackageOptiona')}</h2>
        <span className="gn-meta text-[var(--ink-subtle)]">{t('settings.doNotChangeTheDefault')}</span>
      </div>
      {!isGlobal && (
        <div className="gn-meta flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2 text-[var(--ink-muted)]">
          <span>{t('r22.packs.globalNeedsSwitchNote')}</span>
          <EditorialButton variant="secondary" size="sm" onClick={switchToGlobal}>{t('settings.switchToGlobalSource2')}</EditorialButton>
        </div>
      )}
      <p className="gn-meta text-[var(--ink-subtle)]">
        <span data-pack-mode="cn-direct">{t('r22.packs.cnModeHint')}</span>
        {' '}
        <span data-pack-mode="global">{t('r22.packs.globalModeHint')}</span>
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        {SOURCE_PACKS.map((pack) => {
          const enabled = sources.enabledSourcePacks?.[pack.id] === true
          return (
            <div key={pack.id} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3" data-pack-id={pack.id} data-pack-mode={pack.networkMode}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="gn-caption flex items-center gap-2 font-semibold text-[var(--ink)]">
                    {pack.name}
                    <span className="gn-meta font-normal text-[var(--ink-subtle)]">
                      {pack.networkMode === 'cn-direct' ? t('r22.packs.modeCn') : t('r22.packs.modeGlobal')}
                    </span>
                  </div>
                  <p className="gn-meta mt-1 text-[var(--ink-muted)]">{pack.description}</p>
                </div>
                <label className="gn-meta flex shrink-0 cursor-pointer items-center gap-1.5 text-[var(--ink)]">
                  <input type="checkbox" checked={enabled} onChange={(event) => togglePack(pack.id, event.target.checked)} />
                  {enabled ? t('settings.enabled3') : t('settings.notEnabled')}
                </label>
              </div>
              <ul className="mt-2.5 space-y-1.5 border-t border-[var(--rule)] pt-2">
                {pack.adapters.map((adapter) => {
                  const status = adapterStatuses.find((item) => item.adapterId === adapter.id)
                  const sourceEnabled = enabled && !isPackSourceDisabled(disabledSources, adapter.id)
                  return (
                    <li key={adapter.id} className="flex items-center justify-between gap-2">
                      <label className="gn-meta flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-[var(--ink)]">
                        <input type="checkbox" checked={sourceEnabled} disabled={!enabled}
                          onChange={(event) => togglePackSource(adapter.id, event.target.checked)} />
                        <span className="truncate">{adapter.label}</span>
                        <span className="shrink-0 text-[var(--ink-subtle)]">{t('settings.adapter')}</span>
                      </label>
                      <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">
                        {status?.lastError ? t('settings.abnormal') : status?.lastSyncedAt ? t('settings.items', { itemCount: status.itemCount }) : t('settings.toBeSynchronized')}
                      </span>
                      {onProbe && sourceEnabled && (
                        <EditorialButton variant="ghost" size="sm" disabled={probing}
                          aria-label={`${t('settings.retestSingleSource')} ${adapter.label}`}
                          onClick={() => onProbe({ scope: 'single', targetType: 'adapter', adapterId: adapter.id })}>
                          {t('settings.retestSingleSource')}
                        </EditorialButton>
                      )}
                    </li>
                  )
                })}
                {pack.feeds.map((feed) => {
                  const sourceEnabled = enabled && !isPackSourceDisabled(disabledSources, feed.id)
                  return (
                    <li key={feed.id} className="flex items-center justify-between gap-2">
                      <label className="gn-meta flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 text-[var(--ink)]">
                        <input type="checkbox" checked={sourceEnabled} disabled={!enabled}
                          onChange={(event) => togglePackSource(feed.id, event.target.checked)} />
                        <span className="truncate">{feed.label}</span>
                      </label>
                      <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">RSS</span>
                      {onProbe && sourceEnabled && (
                        <EditorialButton variant="ghost" size="sm" disabled={probing}
                          aria-label={`${t('settings.retestSingleSource')} ${feed.label}`}
                          onClick={() => onProbe({ scope: 'single', targetType: 'rss', feedUrl: feed.url })}>
                          {t('settings.retestSingleSource')}
                        </EditorialButton>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
