import { useEffect, useId, useRef, useState, type FocusEvent, type ReactNode } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { FilterChip } from '@/components/common/FilterChip'
import { useI18n } from '@/i18n/useI18n'
import { LiveWireRuleNotice } from './LiveWireControls'
import type { PulseLifecycleFilter } from './LiveWireRail'

type Region = 'all' | 'cn' | 'en'
export type LiveWireFilters = {
  region?: { value: Region; onChange: (value: Region) => void }
  status?: { value: PulseLifecycleFilter; onChange: (value: PulseLifecycleFilter) => void; surgingAvailable: boolean }
  hideUnverified: boolean
  onToggleHideUnverified: () => void
  mutedKeywords: string[]
  boostKeywords: string[]
  mutedCount: number
  onOpenSourcesSettings: () => void
}

/** One button holds every filter that is not needed at a glance, and says how many of them are on. */
export function LiveWireFilterPanel({ filters }: { filters: LiveWireFilters }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const { region, status, hideUnverified, onToggleHideUnverified } = filters
  const count = Number(Boolean(region && region.value !== 'all')) + Number(Boolean(status && status.value !== 'all')) + Number(hideUnverified)

  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    // Captured first, so the same key does not also leave the story behind the panel.
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key, true)
    }
  }, [open])

  const leave = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }
  const clear = () => {
    region?.onChange('all')
    status?.onChange('all')
    if (hideUnverified) onToggleHideUnverified()
    trigger.current?.focus()
  }
  const openRules = () => {
    setOpen(false)
    filters.onOpenSourcesSettings()
  }

  return (
    <div ref={root} onBlur={leave}>
      <EditorialButton ref={trigger} variant="ghost" icon={<SlidersHorizontal size={14} />}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        aria-label={count ? t('r31.pulse.filterActive', { count }) : t('r31.pulse.filter')}
        className={count ? 'bg-[var(--surface-subtle)] font-semibold text-[var(--ink)]' : undefined}
        onClick={() => setOpen((value) => !value)}>
        {t('r31.pulse.filter')}{count > 0 && ' ' + count}
      </EditorialButton>
      {open && (
        <dialog open id={panelId} aria-label={t('r31.pulse.filter')} data-pulse-filter-panel="" className="gn-filter-panel">
          {status && <LiveWireStatusFilter {...status} />}
          {region && (
            <FilterGroup label={t('pulse.regionFilter')} title={t('r31.pulse.region')}>
              {([['all', t('common.all')], ['cn', t('channels.domestic')], ['en', t('channels.overseas')]] as const).map(([value, label]) => (
                <FilterChip key={value} pressed={region.value === value} onClick={() => region.onChange(value)}>{label}</FilterChip>
              ))}
            </FilterGroup>
          )}
          <FilterGroup label={t('r31.pulse.content')} title={t('r31.pulse.content')}>
            <FilterChip pressed={hideUnverified} onClick={onToggleHideUnverified}>{t('r18.rumor.hideUnverified')}</FilterChip>
          </FilterGroup>
          <div className="flex min-h-7 items-center justify-between gap-2 border-t border-[var(--rule)] pt-2">
            <LiveWireRuleNotice mutedCount={filters.mutedCount} mutedKeywords={filters.mutedKeywords}
              boostKeywords={filters.boostKeywords} onOpenSourcesSettings={openRules} />
            <EditorialButton variant="ghost" className="ml-auto" disabled={!count} onClick={clear}>{t('pulse.clearFilters')}</EditorialButton>
          </div>
        </dialog>
      )}
    </div>
  )
}

function FilterGroup({ label, title, children }: { label: string; title: string; children: ReactNode }) {
  return (
    <div>
      <p aria-hidden className="gn-meta mb-1.5 text-[var(--ink-muted)]">{title}</p>
      <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

function LiveWireStatusFilter({ value, onChange, surgingAvailable }: NonNullable<LiveWireFilters['status']>) {
  const { t } = useI18n()
  const reasonId = useId()
  return (
    <div>
      <FilterGroup label={t('pulse.hotspotStatusFilter')} title={t('r31.pulse.status')}>
        {([
          ['all', t('common.all')],
          ['new', t('settings.newToTheList')],
          ['surging', t('settings.soar')],
          ['cross', t('pulse.crossPlatform')],
        ] as const).map(([option, label]) => {
          const locked = option === 'surging' && !surgingAvailable
          return (
            <FilterChip key={option} pressed={value === option} aria-disabled={locked || undefined}
              aria-describedby={locked ? reasonId : undefined}
              onClick={() => { if (!locked) onChange(option) }}>{label}</FilterChip>
          )
        })}
      </FilterGroup>
      {!surgingAvailable && <p id={reasonId} className="gn-meta mt-1.5 text-[var(--ink-muted)]">{t('pulse.surgingLockedHint')}</p>}
    </div>
  )
}
