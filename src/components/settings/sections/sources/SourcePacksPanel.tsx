import { EditorialButton } from '@/components/common/EditorialButton'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode } from '@/contracts/glassnews'
import { SOURCE_PACKS, isPackSourceDisabled, type SourcePackId } from '@/contracts/source-packs'
import { updateSettings } from '@/settings/store'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

export function SourcePacksPanel({
  settings,
  adapterStatuses = [],
  onSwitchNetworkMode,
  onToast,
}: {
  settings: SettingsV1
  adapterStatuses?: SourceAdapterStatus[]
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  onToast?: (message: string) => void
}) {
  const sources = settings.sources
  const isGlobal = sources.networkMode === 'global'
  const disabledSources = sources.disabledPackSources ?? []

  const togglePack = (packId: SourcePackId, enabled: boolean) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        enabledSourcePacks: { ...(prev.sources.enabledSourcePacks ?? {}), [packId]: enabled },
      },
    }))
    onToast?.(enabled ? '已启用专业源包（全球全源模式生效）' : '已关闭专业源包')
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
    <section aria-label="专业情报源包" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule-strong)] pb-1.5">
        <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">专业情报源包（可选 · 默认全部关闭）</h2>
        <span className="gn-meta text-[var(--ink-subtle)]">不改动默认 56 源开箱集</span>
      </div>
      {!isGlobal && (
        <div className="gn-meta flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2 text-[var(--ink-muted)]">
          <span>当前为「纯国内直连」：专业源包均属海外公开源，仅切换为「全球全源」后并入同步；不会静默修改你的网络模式。</span>
          <EditorialButton variant="secondary" size="sm" onClick={switchToGlobal}>切换为全球全源</EditorialButton>
        </div>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {SOURCE_PACKS.map((pack) => {
          const enabled = sources.enabledSourcePacks?.[pack.id] === true
          return (
            <div key={pack.id} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="gn-caption flex items-center gap-2 font-semibold text-[var(--ink)]">
                    {pack.name}
                    <span className="gn-meta font-normal text-[var(--ink-subtle)]">全球全源</span>
                  </div>
                  <p className="gn-meta mt-1 text-[var(--ink-muted)]">{pack.description}</p>
                </div>
                <label className="gn-meta flex shrink-0 cursor-pointer items-center gap-1.5 text-[var(--ink)]">
                  <input type="checkbox" checked={enabled} onChange={(event) => togglePack(pack.id, event.target.checked)} />
                  {enabled ? '已启用' : '未启用'}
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
                        <span className="shrink-0 text-[var(--ink-subtle)]">适配器</span>
                      </label>
                      <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">
                        {status?.lastError ? '异常' : status?.lastSyncedAt ? `${status.itemCount} 条` : '待同步'}
                      </span>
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
