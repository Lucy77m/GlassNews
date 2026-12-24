import { useEffect, useMemo, useState } from 'react'
import { Check, FolderPlus, Plus, Search, X } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { TopicCategory } from '@/contracts/glassnews'
import type { FeedGroupNode } from '@/contracts/r22'
import {
  SOURCE_DIRECTORY,
  filterSourceDirectory,
  isDirectorySourceSubscribed,
  subscribeDirectorySource,
  unsubscribeDirectorySource,
  type SourceCapability,
  type SourceDirectoryEntry,
} from '@/contracts/source-directory'
import { getR22Bridge } from '@/platform/r22-bridge'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'

type TierFilter = 'all' | 'cn-direct' | 'global'
type CapabilityFilter = 'all' | SourceCapability

const CAPABILITY_ORDER: SourceCapability[] = ['comments', 'podcast', 'fulltext', 'official']
const CATEGORY_ORDER: Array<Exclude<TopicCategory, 'all'>> = ['ai', 'tech', 'finance', 'society', 'culture', 'sports', 'hot']

export function SourceDirectoryPanel({
  settings,
  onToast,
}: {
  settings: DesktopSettingsV1
  onToast?: ToastFn
}) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [tier, setTier] = useState<TierFilter>('all')
  const [category, setCategory] = useState<'all' | Exclude<TopicCategory, 'all'>>('all')
  const [capability, setCapability] = useState<CapabilityFilter>('all')
  const [folders, setFolders] = useState<FeedGroupNode[]>([])
  const [pendingFolderEntryId, setPendingFolderEntryId] = useState<string | null>(null)
  const [newFolderName, setNewFolderName] = useState('')
  const bridgeAvailable = Boolean(getR22Bridge())

  useEffect(() => {
    const bridge = getR22Bridge()
    if (!bridge) return
    let cancelled = false
    void bridge.feedGroups.list()
      .then((result) => {
        if (!cancelled && result && Array.isArray(result.groups)) setFolders(result.groups)
      })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [])

  const capabilityLabels: Record<SourceCapability, string> = {
    comments: t('r22.directory.capComments'),
    podcast: t('r22.directory.capPodcast'),
    fulltext: t('r22.directory.capFulltext'),
    official: t('r22.directory.capOfficial'),
  }

  const filtered = useMemo(
    () => filterSourceDirectory(SOURCE_DIRECTORY, { query, tier, category, capability }),
    [query, tier, category, capability],
  )

  const toggleSubscribe = (entry: SourceDirectoryEntry) => {
    const subscribed = isDirectorySourceSubscribed(settings, entry)
    updateSettings((prev) => (subscribed
      ? unsubscribeDirectorySource(prev, entry)
      : subscribeDirectorySource(prev, entry)))
    onToast?.(t(
      subscribed ? 'r22.directory.unsubscribedToast' : 'r22.directory.subscribedToast',
      { label: entry.label },
    ), 'success')
  }

  const refreshFolders = async () => {
    const bridge = getR22Bridge()
    if (!bridge) return
    try {
      const result = await bridge.feedGroups.list()
      if (result && Array.isArray(result.groups)) setFolders(result.groups)
    } catch {
      // 保留当前文件夹列表
    }
  }

  const assignToFolder = async (entry: SourceDirectoryEntry, groupId?: string, groupName?: string) => {
    const bridge = getR22Bridge()
    if (!bridge) {
      onToast?.(t('r22.directory.folderFailed'), 'error')
      return
    }
    try {
      const result = await bridge.feedGroups.assign({
        feedUrl: entry.url,
        feedTitle: entry.label,
        ...(groupId ? { groupId } : {}),
        ...(groupName ? { groupName } : {}),
      })
      if (result?.ok) {
        onToast?.(t('r22.directory.folderDone', { name: result.groupPath ?? groupName ?? '' }), 'success')
        setPendingFolderEntryId(null)
        setNewFolderName('')
        await refreshFolders()
      } else {
        onToast?.(t('r22.directory.folderFailed'), 'error')
      }
    } catch {
      onToast?.(t('r22.directory.folderFailed'), 'error')
    }
  }

  return (
    <section
      aria-label={t('r22.directory.title')}
      data-r22-directory=""
      className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] p-3"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--rule-strong)] pb-1.5">
        <div className="min-w-0">
          <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('r22.directory.title')}</h2>
          <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('r22.directory.description')}</p>
        </div>
        <span className="gn-meta shrink-0 tabular-nums text-[var(--ink-subtle)]">
          {t('r22.directory.count', { count: filtered.length })}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-[200px] flex-1">
          <span className="sr-only">{t('r22.directory.searchPlaceholder')}</span>
          <Search size={13} aria-hidden className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--ink-subtle)]" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('r22.directory.searchPlaceholder')}
            aria-label={t('r22.directory.searchPlaceholder')}
            className="gn-meta w-full rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] py-1.5 pl-7 pr-2 text-[var(--ink)] focus:border-[var(--accent)]"
          />
        </label>
        <select
          aria-label={t('r22.directory.filterTier')}
          value={tier}
          onChange={(event) => setTier(event.target.value as TierFilter)}
          className="gn-meta rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)]"
        >
          <option value="all">{t('r22.directory.filterTier')} · {t('r22.directory.all')}</option>
          <option value="cn-direct">{t('r22.directory.filterCn')}</option>
          <option value="global">{t('r22.directory.filterGlobal')}</option>
        </select>
        <select
          aria-label={t('r22.directory.filterCategory')}
          value={category}
          onChange={(event) => setCategory(event.target.value as 'all' | Exclude<TopicCategory, 'all'>)}
          className="gn-meta rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)]"
        >
          <option value="all">{t('r22.directory.filterCategory')} · {t('r22.directory.all')}</option>
          {CATEGORY_ORDER.map((item) => (
            <option key={item} value={item}>{CATEGORY_LABELS[item] ?? item}</option>
          ))}
        </select>
        <select
          aria-label={t('r22.directory.filterCapability')}
          value={capability}
          onChange={(event) => setCapability(event.target.value as CapabilityFilter)}
          className="gn-meta rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)]"
        >
          <option value="all">{t('r22.directory.filterCapability')} · {t('r22.directory.all')}</option>
          {CAPABILITY_ORDER.map((item) => (
            <option key={item} value={item}>{capabilityLabels[item]}</option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <p className="gn-meta py-3 text-center text-[var(--ink-subtle)]">{t('r22.directory.empty')}</p>
      ) : (
        <ul className="gn-scroll-fade max-h-[460px] space-y-2 overflow-y-auto pr-1" aria-label={t('r22.directory.title')}>
          {filtered.map((entry) => {
            const subscribed = isDirectorySourceSubscribed(settings, entry)
            const pendingNewFolder = pendingFolderEntryId === entry.id
            const host = (() => {
              try { return new URL(entry.url).hostname.replace(/^www\./, '') } catch { return entry.url }
            })()
            return (
              <li
                key={entry.id}
                data-directory-entry={entry.id}
                data-directory-tier={entry.networkTier}
                className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-2.5 py-2"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="gn-caption font-semibold text-[var(--ink)]">{entry.label}</span>
                      <span
                        data-directory-mode={entry.networkTier}
                        className={cn(
                          'gn-meta rounded-[var(--r-xs)] px-1.5 py-0.5 font-medium',
                          entry.networkTier === 'cn-direct'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
                        )}
                      >
                        {entry.networkTier === 'cn-direct' ? t('r22.packs.modeCn') : t('r22.packs.modeGlobal')}
                      </span>
                      <span className="gn-meta text-[var(--ink-subtle)]">{CATEGORY_LABELS[entry.category] ?? entry.category}</span>
                      <span className="gn-meta truncate text-[var(--ink-subtle)]" title={entry.url}>{host}</span>
                    </div>
                    <p className="gn-meta mt-1 text-[var(--ink-muted)]">{entry.description}</p>
                    {entry.capabilities.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {entry.capabilities.map((cap) => (
                          <span
                            key={cap}
                            data-source-capability={cap}
                            className="gn-meta rounded-[var(--r-xs)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-subtle)]"
                          >
                            {capabilityLabels[cap]}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <EditorialButton
                      variant={subscribed ? 'secondary' : 'primary'}
                      size="sm"
                      icon={subscribed ? <Check size={12} /> : <Plus size={12} />}
                      onClick={() => toggleSubscribe(entry)}
                      data-directory-subscribe={entry.id}
                      aria-pressed={subscribed}
                    >
                      {subscribed ? t('r22.directory.subscribed') : t('r22.directory.subscribe')}
                    </EditorialButton>
                    {bridgeAvailable && (
                      <div className="flex items-center gap-1">
                        <FolderPlus size={12} aria-hidden className="text-[var(--ink-subtle)]" />
                        <select
                          aria-label={t('r22.directory.toFolder')}
                          value=""
                          onChange={(event) => {
                            const value = event.target.value
                            if (!value) return
                            if (value === '__new__') {
                              setPendingFolderEntryId(entry.id)
                              setNewFolderName('')
                              return
                            }
                            const target = folders.find((group) => group.id === value)
                            if (target) void assignToFolder(entry, target.id)
                          }}
                          className="gn-meta max-w-[150px] rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-1.5 py-0.5 text-[var(--ink-muted)]"
                        >
                          <option value="">{t('r22.directory.toFolder')}</option>
                          {folders.map((group) => (
                            <option key={group.id} value={group.id}>{group.path}</option>
                          ))}
                          <option value="__new__">{t('r22.directory.folderNew')}</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>
                {pendingNewFolder && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--rule)] pt-1.5">
                    <input
                      type="text"
                      value={newFolderName}
                      onChange={(event) => setNewFolderName(event.target.value)}
                      placeholder={t('r22.directory.folderNamePlaceholder')}
                      aria-label={t('r22.directory.folderNamePlaceholder')}
                      maxLength={120}
                      className="gn-meta min-w-[160px] flex-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)] focus:border-[var(--accent)]"
                    />
                    <EditorialButton
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        const name = newFolderName.trim()
                        if (!name) return
                        void assignToFolder(entry, undefined, name)
                      }}
                    >
                      {t('r22.directory.folderConfirm')}
                    </EditorialButton>
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      icon={<X size={12} />}
                      onClick={() => { setPendingFolderEntryId(null); setNewFolderName('') }}
                    >
                      {t('r22.directory.folderCancel')}
                    </EditorialButton>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
