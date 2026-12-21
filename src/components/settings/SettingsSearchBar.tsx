import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Pin, Search, X } from 'lucide-react'
import { hasSectionModifications } from '@/lib/byok-helpers'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { getPlatformAdapter } from '@/platform'
import { getR20Bridge } from '@/platform/r20-bridge'
import { SETTINGS_SECTIONS, type SettingsSectionId, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { cn } from '@/lib/utils'
import { searchSettings, type SettingsSearchEntry } from './settings-search-index'

export interface SettingsSearchTarget {
  section: SettingsSectionId
  anchor?: string
  entryId: string
}

type SettingsSearchBarProps = {
  settings: SettingsV1
  onSelect: (target: SettingsSearchTarget) => void
}

export function SettingsSearchBar({ settings, onSelect }: SettingsSearchBarProps) {
  const { t } = useI18n()
  const desktop = getPlatformAdapter().desktop
  const hasDesktop = !!desktop
  const hasGithub = !!desktop?.github
  const hasSearchWatch = typeof window !== 'undefined' && !!getR20Bridge()?.searchWatch
  const [query, setQuery] = useState('')
  const [modifiedOnly, setModifiedOnly] = useState(false)
  const [open, setOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)

  const modifiedSections = useMemo(
    () => SETTINGS_SECTIONS.filter((item) => hasSectionModifications(settings, item.id)),
    [settings],
  )

  const results = useMemo(() => {
    const trimmed = query.trim()
    if (!trimmed) return []
    const available = { desktop: hasDesktop, github: hasGithub, 'search-watch': hasSearchWatch }
    const hits = searchSettings(trimmed, t).filter((entry) => !entry.requires || available[entry.requires])
    if (!modifiedOnly) return hits.slice(0, 12)
    const modifiedIds = new Set(modifiedSections.map((item) => item.id))
    return hits.filter((entry) => modifiedIds.has(entry.section)).slice(0, 12)
  }, [query, modifiedOnly, modifiedSections, t, hasDesktop, hasGithub, hasSearchWatch])

  const showSectionList = modifiedOnly && !query.trim()
  const itemCount = showSectionList ? modifiedSections.length : results.length

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  useEffect(() => {
    setActiveIdx(0)
  }, [query, modifiedOnly])

  const chooseEntry = (entry: SettingsSearchEntry) => {
    onSelect({ section: entry.section, anchor: entry.anchor, entryId: entry.id })
    setOpen(false)
    setQuery('')
  }

  const chooseSection = (sectionId: SettingsSectionId) => {
    onSelect({ section: sectionId, entryId: `section:${sectionId}` })
    setOpen(false)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
      return
    }
    if (itemCount === 0) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIdx((idx) => (idx + 1) % itemCount)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIdx((idx) => (idx - 1 + itemCount) % itemCount)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      if (showSectionList) {
        const target = modifiedSections[activeIdx]
        if (target) chooseSection(target.id)
      } else {
        const target = results[activeIdx]
        if (target) chooseEntry(target)
      }
    }
  }

  const dropdownVisible = open && (query.trim().length > 0 || modifiedOnly)

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <div className="flex min-w-0 items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5 focus-within:border-[var(--rule-strong)]">
          <Search size={13} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
          <input
            type="text"
            value={query}
            aria-label={t('r23.settings.searchAria')}
            placeholder={t('r23.settings.searchPlaceholder')}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            onChange={(event) => {
              setQuery(event.target.value)
              setOpen(true)
            }}
            className="gn-caption min-w-0 flex-1 bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              aria-label={t('r23.settings.clearSearch')}
              onClick={() => {
                setQuery('')
                setOpen(true)
              }}
              className="gn-meta shrink-0 cursor-pointer rounded p-0.5 text-[var(--ink-subtle)] hover:text-[var(--ink)]"
            >
              <X size={12} />
            </button>
          )}
        </div>
        <button
          type="button"
          aria-pressed={modifiedOnly}
          onClick={() => {
            setModifiedOnly((prev) => !prev)
            setOpen(true)
          }}
          className={cn(
            'gn-meta inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-[var(--r-pill)] border px-2.5 py-1 transition-colors',
            modifiedOnly
              ? 'border-[var(--rule-strong)] bg-[var(--accent-soft)] font-medium text-[var(--ink)]'
              : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
          )}
        >
          <Pin size={11} aria-hidden />
          {t('r23.settings.modifiedOnly')}
        </button>
      </div>

      {dropdownVisible && (
        <div
          role="listbox"
          aria-label={t('r23.settings.searchResultAria')}
          className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-[min(52vh,420px)] overflow-y-auto rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-popover)]"
        >
          {showSectionList ? (
            modifiedSections.length === 0 ? (
              <div className="gn-caption px-3 py-4 text-[var(--ink-subtle)]">{t('r23.settings.modifiedEmpty')}</div>
            ) : (
              <>
                <div className="gn-meta px-2.5 pt-1 pb-1.5 font-medium text-[var(--ink-subtle)]">
                  {t('r23.settings.modifiedSection')} · {t('r23.settings.resultCount', { count: modifiedSections.length })}
                </div>
                {modifiedSections.map((item, idx) => {
                  const active = idx === activeIdx
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseMove={() => setActiveIdx(idx)}
                      onClick={() => chooseSection(item.id)}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--r-sm)] px-2.5 py-1.5 text-left',
                        active ? 'bg-[var(--accent-soft)] text-[var(--ink)]' : 'text-[var(--ink)] hover:bg-[var(--surface-tint)]',
                      )}
                    >
                      <span className="gn-caption font-medium">{t(SETTINGS_SECTION_I18N_KEYS[item.id])}</span>
                      <span className="gn-meta text-[var(--ink-subtle)]">
                        {t('r23.settings.jumpTo', { section: t(SETTINGS_SECTION_I18N_KEYS[item.id]) })}
                      </span>
                    </button>
                  )
                })}
              </>
            )
          ) : results.length === 0 ? (
            <div className="gn-caption px-3 py-4 text-[var(--ink-subtle)]">
              {modifiedOnly ? t('r23.settings.modifiedEmpty') : t('r23.settings.noResults')}
            </div>
          ) : (
            <>
              <div className="gn-meta px-2.5 pt-1 pb-1.5 font-medium text-[var(--ink-subtle)]">
                {t('r23.settings.resultCount', { count: results.length })}
              </div>
              {results.map((entry, idx) => {
                const active = idx === activeIdx
                const sectionLabel = t(
                  SETTINGS_SECTION_I18N_KEYS[entry.section],
                )
                return (
                  <button
                    key={entry.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseMove={() => setActiveIdx(idx)}
                    onClick={() => chooseEntry(entry)}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--r-sm)] px-2.5 py-1.5 text-left',
                      active ? 'bg-[var(--accent-soft)] text-[var(--ink)]' : 'text-[var(--ink)] hover:bg-[var(--surface-tint)]',
                    )}
                  >
                    <span className="gn-caption min-w-0 truncate font-medium">{t(entry.titleKey)}</span>
                    <span className="gn-meta shrink-0 text-[var(--ink-subtle)]">{sectionLabel}</span>
                  </button>
                )
              })}
            </>
          )}
        </div>
      )}
    </div>
  )
}
