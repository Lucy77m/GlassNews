import { createPortal } from 'react-dom'
import { useLayoutEffect, useRef } from 'react'
import { onRovingKeyDown } from '@/lib/roving-keys'
import { hasSectionModifications } from '@/lib/byok-helpers'
import { cn } from '@/lib/utils'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { desktopCompactLabels } from '@/i18n/desktop-presentation'
import { useI18n } from '@/i18n/useI18n'
import { getPlatformAdapter } from '@/platform'
import { SETTINGS_SECTIONS, type SettingsSectionId, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { SettingsSearchBar, type SettingsSearchTarget } from './SettingsSearchBar'

export function SettingsOverlayNavigation({
  settingsNav, section, settings, rightRailCollapsed, onSectionChange, onSearchSelect,
}: {
  settingsNav?: HTMLDivElement | null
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

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const btn = tabRefs.current[section]
      if (!btn) return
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
  }, [section, rightRailCollapsed, locale, settingsNav])

  const tabs = (
      <div
        ref={tabListRef}
        aria-orientation={settingsNav ? 'vertical' : 'horizontal'}
        className={settingsNav ? 'flex flex-col gap-0.5' : 'flex min-w-0 flex-nowrap overflow-x-auto'}
        role="tablist"
        onKeyDown={onRovingKeyDown}
        aria-label={t('settings.setCategories')}
      >
        {SETTINGS_SECTIONS.map((item) => {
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
              className={cn(
                'gn-ui relative inline-flex shrink-0 cursor-pointer items-center py-1.5 whitespace-nowrap transition-colors duration-150',
                settingsNav ? 'h-8 rounded-[var(--r-sm)] hover:bg-[var(--surface)]' : 'border-b-2 border-transparent',
                selected && (settingsNav ? 'gn-nav-current' : '!border-[var(--accent)]'),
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
  )
  return (
    <div data-centered={(settingsNav && rightRailCollapsed) || undefined} className="gn-settings-bar shrink-0 border-b border-[var(--rule)] py-2">
      {settingsNav ? createPortal(tabs, settingsNav) : tabs}
      <div className={settingsNav ? undefined : 'mt-2'}>
        <SettingsSearchBar settings={settings} onSelect={onSearchSelect} />
      </div>
    </div>
  )
}
