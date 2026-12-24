import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { hasSectionModifications } from '@/lib/byok-helpers'
import { cn } from '@/lib/utils'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { desktopCompactLabels } from '@/i18n/desktop-presentation'
import { useI18n } from '@/i18n/useI18n'
import { getPlatformAdapter } from '@/platform'
import { SETTINGS_SECTIONS, type SettingsSectionId, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { SettingsSearchBar, type SettingsSearchTarget } from './SettingsSearchBar'

export function SettingsOverlayNavigation({
  section, settings, rightRailCollapsed, onSectionChange, onSearchSelect,
}: {
  section: SettingsSectionId
  settings: SettingsV1
  rightRailCollapsed: boolean
  onSectionChange: (section: SettingsSectionId) => void
  onSearchSelect: (target: SettingsSearchTarget) => void
}) {
  const { t, locale } = useI18n()
  const compactLabels = desktopCompactLabels(locale, getPlatformAdapter().desktop?.platform)
  const tabListRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [indicator, setIndicator] = useState({ left: 0, top: 0, width: 0, height: 0 })

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const btn = tabRefs.current[section]
      if (!btn) return
      setIndicator({ left: btn.offsetLeft, top: btn.offsetTop, width: btn.offsetWidth, height: btn.offsetHeight })
      // Keep direct jumps (e.g. to diagnostics) visible on scaled desktops.
      btn.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    }
    updateIndicator()
    if (typeof ResizeObserver === 'undefined' || !tabListRef.current) return
    const ro = new ResizeObserver(updateIndicator)
    ro.observe(tabListRef.current)
    const activeTab = tabRefs.current[section]
    if (activeTab) ro.observe(activeTab)
    return () => ro.disconnect()
  }, [section, rightRailCollapsed, locale])

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIdx = (idx + delta + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length
    const next = SETTINGS_SECTIONS[nextIdx]
    if (next) {
      onSectionChange(next.id)
      const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      tabs?.[nextIdx]?.focus()
    }
  }

  return (
    <div className="shrink-0 border-b border-[var(--rule)] px-6 py-2.5">
      <div
        ref={tabListRef}
        className="relative flex min-w-0 max-w-full flex-wrap items-center gap-0.5 overflow-x-auto rounded-[var(--r-md)] bg-[var(--segment-track)] p-1 whitespace-nowrap"
        role="tablist"
        aria-label={t('settings.setCategories')}
      >
        {indicator.width > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 left-0 rounded-[var(--r-sm)] bg-[var(--surface)] shadow-[var(--segment-shadow)] transition-[transform,width,height] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              width: `${indicator.width}px`,
              height: `${indicator.height}px`,
              transform: `translate(${indicator.left}px, ${indicator.top}px)`,
            }}
          />
        )}
        {SETTINGS_SECTIONS.map((item, idx) => {
          const selected = item.id === section
          const modified = hasSectionModifications(settings, item.id)
          const fullLabel = t(SETTINGS_SECTION_I18N_KEYS[item.id])
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[item.id] = el
              }}
              type="button"
              role="tab"
              tabIndex={selected ? 0 : -1}
              aria-selected={selected}
              title={fullLabel}
              aria-label={compactLabels ? (modified ? fullLabel + ' · ' + t('settings.customized') : fullLabel) : undefined}
              onClick={() => onSectionChange(item.id)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={cn(
                'gn-caption relative z-10 inline-flex shrink-0 cursor-pointer items-center rounded-[var(--r-sm)] py-1.5 whitespace-nowrap transition-colors duration-150',
                compactLabels ? 'gap-1 px-2' : 'gap-1.5 px-2.5',
                selected
                  ? 'font-semibold text-[var(--ink)]'
                  : 'font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]',
              )}
            >
              <span data-r29-settings-tab-label={item.id} className="whitespace-nowrap">{compactLabels?.settings[item.id] ?? fullLabel}</span>
              {modified && (
                <span
                  aria-label={t('settings.customized')}
                  className="size-1.5 rounded-full bg-[var(--accent)]"
                />
              )}
            </button>
          )
        })}
      </div>
      <div className="mt-2.5">
        <SettingsSearchBar settings={settings} onSelect={onSearchSelect} />
      </div>
    </div>
  )
}
