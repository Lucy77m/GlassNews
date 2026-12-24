import type { RefObject } from 'react'
import { Download, Search, Sparkles, X } from 'lucide-react'
import type { ToastFn } from '@/lib/toast-store'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import type { EntityProfileResult } from '@/contracts/r23'
import { useI18n } from '@/i18n/useI18n'
import { formatRelativeTimeZh } from '@/lib/format'
import { cn } from '@/lib/utils'

type EntityArchiveSearchRailProps = {
  inputRef: RefObject<HTMLInputElement | null>
  query: string
  onQueryChange: (query: string) => void
  onSearch: () => void
  entity: string
  days: 7 | 30
  onDaysChange: (days: 7 | 30) => void
  candidateEntities?: string[]
  hotEntities: string[]
  selectEntity: (name: string) => void
  profile: EntityProfileResult | null
  onExport: () => void
  onAddToMainline: () => void
  onToast?: ToastFn
}

export function EntityArchiveSearchRail({
  inputRef, query, onQueryChange, onSearch, entity, days, onDaysChange, candidateEntities = [],
  hotEntities, selectEntity, profile, onExport, onAddToMainline, onToast,
}: EntityArchiveSearchRailProps) {
  const { t } = useI18n()
  const renderEntityChips = () => {
    if (![...candidateEntities, ...hotEntities].some(name => name.trim())) return null
    const hasCandidates = candidateEntities.length > 0
    return (
      <div className="space-y-2 border-t border-[var(--rule)] pt-3">
        {hasCandidates && (
          <div className="space-y-1.5">
            <p className="gn-meta font-semibold text-[var(--ink-subtle)]">{t('r23.entity.candidates')}</p>
            <div className="flex flex-wrap gap-1.5">
              {candidateEntities.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => selectEntity(name)}
                  className={cn(
                    'gn-meta cursor-pointer rounded-[var(--r-xs)] border px-2 py-1 transition-colors',
                    entity === name
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                  )}
                >{name}</button>
              ))}
            </div>
          </div>
        )}
        {hotEntities.length > 0 && (
          <div className="space-y-1.5">
            <p className="gn-meta font-semibold text-[var(--ink-subtle)]">{t('r23.entity.hotEntities')}</p>
            <div className="flex flex-wrap gap-1.5">
              {hotEntities.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => selectEntity(name)}
                  className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
                >{name}</button>
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <RailColumn ariaLabel={t('r23.entity.title')}>
      <div className="space-y-3">
        <div className="gn-watchlist-search">
          <Search size={13} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
          <input ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') onSearch() }}
            placeholder={t('r23.entity.searchPlaceholder')}
            aria-label={t('r23.entity.searchAria')}
            className="gn-watchlist-search-input"
          />
          {query && (
            <button type="button" aria-label={t('common.close')} onClick={() => onQueryChange('')} className="gn-icon-btn size-5">
              <X size={12} aria-hidden />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <EditorialButton variant="primary" size="sm" icon={<Search size={13} />} onClick={onSearch}>
            {t('r23.entity.search')}
          </EditorialButton>
          <div className="gn-pill-strip" role="group" aria-label={t('r23.entity.days30')}>
            {([7, 30] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={days === value}
                onClick={() => onDaysChange(value)}
                className={days === value ? 'gn-filter-pill gn-filter-pill-active' : 'gn-filter-pill'}
              >
                {value === 7 ? t('r23.entity.days7') : t('r23.entity.days30')}
              </button>
            ))}
          </div>
        </div>
        {renderEntityChips()}

        {profile && profile.topicCount > 0 && (
          <div className="space-y-2 border-t border-[var(--rule)] pt-3">
            <p className="font-editorial gn-subtitle font-semibold text-[var(--ink)]">{profile.entity}</p>
            <p className="gn-meta text-[var(--ink-muted)]">
              {t('r23.entity.topicCount', { count: profile.topicCount })} · {t('r23.entity.sourceCount', { count: profile.sourceCount })}
            </p>
            <div className="flex flex-wrap gap-1.5 pt-1">
              <EditorialButton variant="secondary" size="sm" icon={<Download size={13} />} onClick={onExport}>
                {t('r23.entity.exportBrief')}
              </EditorialButton>
              <EditorialButton variant="secondary" size="sm" icon={<Sparkles size={13} />} onClick={onAddToMainline}>
                {t('r23.entity.addMainline')}
              </EditorialButton>
              <AddToDossierButton
                itemKind="note"
                entityId={`entity:${profile.entity}`}
                title={`${profile.entity} · ${t('r23.entity.title')}`}
                excerpt={`${t('r23.entity.topicCount', { count: profile.topicCount })} / ${t('r23.entity.sourceCount', { count: profile.sourceCount })}`}
                compact
                onAdded={() => onToast?.(t('r23.entity.exported'), 'success')}
              />
            </div>
            <p className="gn-meta text-[var(--ink-subtle)]">{t('r23.entity.generatedAt', { time: formatRelativeTimeZh(profile.generatedAt) })}</p>
          </div>
        )}
      </div>
    </RailColumn>
  )
}
