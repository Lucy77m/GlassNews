import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Pin, Search, X } from 'lucide-react'
import { hasSectionModifications } from '@/lib/byok-helpers'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { useLayer } from '@/lib/layer-stack'
import { getPlatformAdapter } from '@/platform'
import { getR20Bridge } from '@/platform/r20-bridge'
import { SETTINGS_SECTIONS, type SettingsSectionId, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { cn } from '@/lib/utils'
import { FilterChip } from '@/components/common/FilterChip'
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

type TranslateSettings = ReturnType<typeof useI18n>['t']
type SearchCapabilities = Record<NonNullable<SettingsSearchEntry['requires']>, boolean>
type SettingOption = { target: SettingsSearchTarget; title: string; detail: string }

function readSearchCapabilities(): SearchCapabilities {
  const desktop = getPlatformAdapter().desktop
  return {
    desktop: !!desktop,
    github: !!desktop?.github,
    'search-watch': typeof window !== 'undefined' && !!getR20Bridge()?.searchWatch,
  }
}

function settingOptions(
  term: string,
  modifiedOnly: boolean,
  modifiedSections: readonly SettingsSectionId[],
  capabilities: SearchCapabilities,
  t: TranslateSettings,
): SettingOption[] {
  if (!term) {
    if (!modifiedOnly) return []
    return modifiedSections.map(section => {
      const title = t(SETTINGS_SECTION_I18N_KEYS[section])
      return { title, detail: t('r23.settings.jumpTo', { section: title }), target: { section, entryId: `section:${section}` } }
    })
  }

  const modified = modifiedOnly ? new Set(modifiedSections) : null
  return searchSettings(term, t)
    .filter(entry => (!entry.requires || capabilities[entry.requires]) && (!modified || modified.has(entry.section)))
    .slice(0, 12)
    .map(entry => ({
      title: t(entry.titleKey),
      detail: t(SETTINGS_SECTION_I18N_KEYS[entry.section]),
      target: { section: entry.section, anchor: entry.anchor, entryId: entry.id },
    }))
}

function SettingsSearchResults({ options, activeIdx, showSectionList, modifiedOnly, t, onHighlight, onChoose }: {
  options: SettingOption[]
  activeIdx: number
  showSectionList: boolean
  modifiedOnly: boolean
  t: TranslateSettings
  onHighlight: (idx: number) => void
  onChoose: (target: SettingsSearchTarget) => void
}) {
  return (
    <div
      role="listbox"
      aria-label={t('r23.settings.searchResultAria')}
      className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-[min(52vh,420px)] overflow-y-auto rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--surface)] p-1.5 shadow-[var(--shadow-popover)]"
    >
      {options.length === 0 ? (
        <div className="gn-caption px-3 py-4 text-[var(--ink-subtle)]">
          {modifiedOnly ? t('r23.settings.modifiedEmpty') : t('r23.settings.noResults')}
        </div>
      ) : (
        <>
          <div className="gn-meta px-2.5 pt-1 pb-1.5 font-medium text-[var(--ink-subtle)]">
            {showSectionList && <>{t('r23.settings.modifiedSection')} · </>}
            {t('r23.settings.resultCount', { count: options.length })}
          </div>
          {options.map(({ target, title, detail }, idx) => (
            <button
              key={target.entryId}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              onMouseMove={() => onHighlight(idx)}
              onClick={() => onChoose(target)}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[var(--r-sm)] px-2.5 py-1.5 text-left',
                idx === activeIdx ? 'bg-[var(--accent-soft)] text-[var(--ink)]' : 'text-[var(--ink)] hover:bg-[var(--surface-tint)]',
              )}
            >
              <span className={cn('gn-caption font-medium', !showSectionList && 'min-w-0 truncate')}>{title}</span>
              <span className={cn('gn-meta text-[var(--ink-subtle)]', !showSectionList && 'shrink-0')}>{detail}</span>
            </button>
          ))}
        </>
      )}
    </div>
  )
}

export function SettingsSearchBar({ settings, onSelect }: SettingsSearchBarProps) {
  const { t } = useI18n()
  const { desktop, github, 'search-watch': searchWatch } = readSearchCapabilities()
  const [query, setQuery] = useState('')
  const [modifiedOnly, setModifiedOnly] = useState(false)
  const [open, setOpen] = useState(false)
  const [activeIdx, setActiveIdx] = useState(0)
  const rootRef = useRef<HTMLDivElement | null>(null)

  const modifiedSections = useMemo(
    () => SETTINGS_SECTIONS.map(item => item.id).filter(id => hasSectionModifications(settings, id)),
    [settings],
  )
  const term = query.trim()
  const showSectionList = modifiedOnly && !term
  const options = useMemo(
    () => settingOptions(term, modifiedOnly, modifiedSections, { desktop, github, 'search-watch': searchWatch }, t),
    [term, modifiedOnly, modifiedSections, desktop, github, searchWatch, t],
  )

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open])

  const changeQuery = (value: string) => {
    setQuery(value)
    setActiveIdx(0)
    setOpen(true)
  }

  const chooseOption = (target: SettingsSearchTarget) => {
    onSelect(target)
    setOpen(false)
    if (target.anchor) {
      setQuery('')
      setActiveIdx(0)
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (options.length === 0) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIdx((idx) => (idx + step + options.length) % options.length)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const selected = options[activeIdx]
      if (selected) chooseOption(selected.target)
    }
  }

  const dropdownVisible = open && (!!term || modifiedOnly)
  useLayer(dropdownVisible, () => setOpen(false), { kind: 'inline', covers: false })

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <div className="flex min-w-0 items-center gap-2">
        <div className="gn-focus-frame flex min-w-0 flex-1 items-center gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] px-2.5 py-1.5">
          <Search size={14} className="shrink-0 text-[var(--ink-subtle)]" aria-hidden />
          <input
            type="text"
            value={query}
            aria-label={t('r23.settings.searchAria')}
            placeholder={t('r23.settings.searchPlaceholder')}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            onChange={(event) => changeQuery(event.target.value)}
            className="gn-caption min-w-0 flex-1 bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
          />
          {query && (
            <EditorialButton
              type="button"
              aria-label={t('r23.settings.clearSearch')}
              onClick={() => changeQuery('')}
              variant="plain" className="gn-meta shrink-0 rounded p-0.5 text-[var(--ink-subtle)] hover:text-[var(--ink)]"
            >
              <X size={14} />
            </EditorialButton>
          )}
        </div>
        <FilterChip
          pressed={modifiedOnly}
          icon={<Pin size={14} aria-hidden />}
          onClick={() => {
            setModifiedOnly((prev) => !prev)
            setActiveIdx(0)
            setOpen(true)
          }}
        >
          {t('r23.settings.modifiedOnly')}
        </FilterChip>
      </div>

      {dropdownVisible && (
        <SettingsSearchResults options={options} activeIdx={activeIdx} showSectionList={showSectionList}
          modifiedOnly={modifiedOnly} t={t} onHighlight={setActiveIdx} onChoose={chooseOption} />
      )}
    </div>
  )
}
