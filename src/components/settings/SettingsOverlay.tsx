import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { RotateCcw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import { hasSectionModifications } from '@/lib/byok-helpers'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { cn } from '@/lib/utils'
import { getPlatformAdapter, type PlatformStorageBackend } from '@/platform'
import { SETTINGS_SECTIONS, type SettingsSectionId, type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { desktopCompactLabels } from '@/i18n/desktop-presentation'
import { useI18n } from '@/i18n/useI18n'
import { type CredentialSummaryView, resetSection, useSettingsSaveStatus } from '@/settings/store'
import { SettingsInspector } from './inspector/SettingsInspector'
import { AppearanceSection } from './sections/AppearanceSection'
import { ByokSection } from './sections/ByokSection'
import { OpticsDiagnosticsSection } from './sections/OpticsDiagnosticsSection'
import { ReadingExportSection } from './sections/ReadingExportSection'
import { ShortcutsSection } from './sections/ShortcutsSection'
import { SourcesSection } from './sections/SourcesSection'
import { AgentAccessSection } from './sections/AgentAccessSection'
import { AutomationPushSection } from './sections/AutomationPushSection'
import { SettingsSearchBar, type SettingsSearchTarget } from './SettingsSearchBar'
import { useSettingsFocusAnchor, type SettingsFocusAnchor } from './useSettingsFocusAnchor'
import type { SettingsFocusRequest } from '@/app/hooks/useSettingsPanelNavigation'

type SettingsOverlayProps = {
  section: SettingsSectionId
  onSectionChange: (section: SettingsSectionId) => void
  externalFocusRequest?: SettingsFocusRequest
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  shortcutStatus: { activeAccelerator: string; error?: string }
  cluster: TopicCluster | null
  probe: LiquidGlassProbe | null
  rightRailCollapsed?: boolean
  exiting?: boolean
  onRefreshProbe: () => void
  onOpenContrast: () => void
  onClose: () => void
  onToast: (message: string) => void
  onSyncAll: () => void
  onRefreshBackend?: () => Promise<unknown>
  onSyncAdapter: (id: Platform) => void
  onSwitchNetworkMode?: (mode: NetworkMode) => void
  onSyncFeeds: () => void
  syncingAll: boolean
  syncingAdapterId: Platform | null
  syncingFeeds: boolean
  syncStatuses: BackendSyncStatus[]
  adapterStatuses: SourceAdapterStatus[]
}

export function SettingsOverlay({
  section,
  onSectionChange,
  externalFocusRequest,
  settings,
  credentials,
  storageBackend,
  shortcutStatus,
  cluster,
  probe,
  rightRailCollapsed = false,
  exiting = false,
  onRefreshProbe,
  onOpenContrast,
  onClose,
  onToast,
  onSyncAll,
  onRefreshBackend,
  onSyncAdapter,
  onSwitchNetworkMode,
  onSyncFeeds,
  syncingAll,
  syncingAdapterId,
  syncingFeeds,
  syncStatuses,
  adapterStatuses,
}: SettingsOverlayProps) {
  const { t, locale } = useI18n()
  const compactLabels = desktopCompactLabels(locale, getPlatformAdapter().desktop?.platform)
  const { saveStatus, saveError } = useSettingsSaveStatus()
  const [previewAppearance, setPreviewAppearance] = useState<
    Partial<SettingsV1['appearance']> | null
  >(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [searchTarget, setSearchTarget] = useState<(SettingsSearchTarget & SettingsFocusAnchor) | null>(null)
  const nextSearchNonce = useRef(0)
  const tabListRef = useRef<HTMLDivElement | null>(null)
  const settingsScrollRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const [indicator, setIndicator] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  })

  const [prevSection, setPrevSection] = useState(section)
  if (prevSection !== section) {
    setPrevSection(section)
    setConfirmReset(false)
    if (searchTarget && searchTarget.section !== section) setSearchTarget(null)
  }

  const matchingExternal = externalFocusRequest?.section === section ? externalFocusRequest : undefined
  const matchingSearch = searchTarget?.section === section ? searchTarget : undefined
  const focusAnchor = !exiting ? matchingExternal ?? matchingSearch : undefined
  useSettingsFocusAnchor(settingsScrollRef, focusAnchor)

  useLayoutEffect(() => {
    const updateIndicator = () => {
      const btn = tabRefs.current[section]
      if (!btn) return
      setIndicator({ left: btn.offsetLeft, width: btn.offsetWidth })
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

  const currentSectionLabel = t(SETTINGS_SECTION_I18N_KEYS[section])
  const credentialCount = Object.values(credentials).filter((c) => c.configured).length

  const handleSearchSelect = (target: SettingsSearchTarget) => {
    setPreviewAppearance(null)
    setConfirmReset(false)
    setSearchTarget({ ...target, anchor: target.anchor ?? `section-${target.section}`, nonce: ++nextSearchNonce.current })
    if (target.section !== section) {
      onSectionChange(target.section)
    }
  }

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const delta = event.key === 'ArrowRight' ? 1 : -1
    const nextIdx = (idx + delta + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length
    const next = SETTINGS_SECTIONS[nextIdx]
    if (next) {
      setPreviewAppearance(null)
      onSectionChange(next.id)
      const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      tabs?.[nextIdx]?.focus()
    }
  }

  const renderSettingsFooter = () => (
    <div className="gn-meta flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] bg-[var(--surface-tint)]/75 px-8 py-3 text-[var(--ink-muted)] max-[1180px]:px-4">
      <span role="status">
        {saveStatus === 'saving' ? t('settings.savingSettings') : saveStatus === 'error' ? t('settings.saveFailed2', { v0: saveError ?? t('settings.pleaseTryAgain') }) : saveStatus === 'saved' ? t('settings.settingsHaveBeenSavedTo') : t('settings.settingsLoaded')}
      </span>

      <div className="flex flex-wrap items-center gap-2.5">
        {confirmReset ? (
          <div className="flex items-center gap-1.5">
            <span className="gn-meta text-[var(--vermilion)]">{t('common.recover')}{currentSectionLabel}{t('settings.default')}</span>
            <EditorialButton
              variant="danger"
              size="sm"
              onClick={() => {
                setPreviewAppearance(null)
                setConfirmReset(false)
                resetSection(section)
                onToast(t('settings.defaultSettingsRestored', { currentSectionLabel }))
              }}
            >{t('settings.confirmRecovery')}</EditorialButton>
            <EditorialButton
              variant="ghost"
              size="sm"
              onClick={() => setConfirmReset(false)}
            >{t('common.cancel')}</EditorialButton>
          </div>
        ) : (
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<RotateCcw size={12} />}
            onClick={() => setConfirmReset(true)}
          >{t('settings.restoreTheDefaultOfThis')}</EditorialButton>
        )}

        <EditorialButton variant="primary" size="sm" onClick={onClose}>{t('settings.doneEsc')}</EditorialButton>
      </div>
    </div>
  )

  const renderSectionNavigation = () => (
    <div className="shrink-0 border-b border-[var(--rule)] px-6 py-2.5">
      <div
        ref={tabListRef}
        className="relative flex min-w-0 max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] bg-[var(--segment-track)] p-1 whitespace-nowrap"
        role="tablist"
        aria-label={t('settings.setCategories')}
      >
        {indicator.width > 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-[7px] bg-[var(--surface)] shadow-[var(--segment-shadow)] transition-[transform,width] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{
              width: `${indicator.width}px`,
              transform: `translateX(${indicator.left}px)`,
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
              onClick={() => {
                setPreviewAppearance(null)
                onSectionChange(item.id)
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className={cn(
                'gn-caption relative z-10 inline-flex shrink-0 cursor-pointer items-center rounded-[7px] py-1.5 whitespace-nowrap transition-colors duration-150',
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
        <SettingsSearchBar settings={settings} onSelect={handleSearchSelect} />
      </div>
    </div>
  )

  const renderSettingsContent = () => (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={settingsScrollRef} data-settings-scroll="" className="gn-scroll-fade @container/settings min-h-0 flex-1 overflow-y-auto px-8 py-6 pb-10 max-[1180px]:px-4">
      <ErrorBoundary key={section}>
      <div data-settings-anchor={`section-${section}`} className={cn(rightRailCollapsed && 'mx-auto w-full max-w-[820px]')}>
        {section === 'appearance' && (
          <AppearanceSection settings={settings} onPreviewChange={setPreviewAppearance} />
        )}

        {section === 'reading' && <ReadingExportSection settings={settings} />}

        {section === 'byok' && (
          <ByokSection
            settings={settings}
            credentials={credentials}
            storageBackend={storageBackend}
            onToast={onToast}
          />
        )}

        {section === 'agent' && (
          <AgentAccessSection settings={settings} onToast={onToast} />
        )}
        {section === 'automation' && (
          <AutomationPushSection settings={settings} onToast={onToast} />
        )}
        {section === 'sources' && (
          <SourcesSection
            settings={settings}
            adapterStatuses={adapterStatuses}
            syncingAll={syncingAll}
            syncingAdapterId={syncingAdapterId}
            onSyncAll={onSyncAll}
            onSyncAdapter={onSyncAdapter}
            onSwitchNetworkMode={onSwitchNetworkMode}
            onSyncFeeds={onSyncFeeds}
            syncingFeeds={syncingFeeds}
            syncStatuses={syncStatuses}
            onToast={onToast}
            onRefresh={onRefreshBackend}
            focusAnchor={focusAnchor}
          />
        )}

        {section === 'shortcuts' && (
          <ShortcutsSection
            settings={settings}
            shortcutStatus={shortcutStatus}
            storageBackend={storageBackend}
            onToast={onToast}
          />
        )}

        {section === 'diagnostics' && (
          <OpticsDiagnosticsSection
            settings={settings}
            probe={probe}
            storageBackend={storageBackend}
            credentialCount={credentialCount}
            onToast={onToast}
            onRefreshBackend={onRefreshBackend}
          />
        )}
      </div>
      </ErrorBoundary>
    </div>
    <ScrollToTopButton scrollRef={settingsScrollRef} resetKey={section} />
    </div>
  )

  return (
    <div
      role="region"
      aria-label={t('shell.settings')}
      className={cn(
        'absolute inset-0 z-20 overflow-hidden bg-[var(--canvas)]',
        exiting ? 'animate-overlay-out pointer-events-none' : 'animate-overlay-in',
      )}
    >
      <h1 className="sr-only">{t('settings.workbenchSetup')}</h1>

      <SplitWorkspace railPosition="right"
        collapsed={rightRailCollapsed}
        main={
          <section
            aria-label={t('settings.settingItemConfigurationArea')}
            className="gn-sheet flex h-full flex-col overflow-hidden"
          >
            {renderSectionNavigation()}

            {renderSettingsContent()}

            {renderSettingsFooter()}
          </section>
        }
        rail={
          <SettingsInspector
            section={section}
            settings={settings}
            previewAppearance={previewAppearance}
            cluster={cluster}
            credentials={credentials}
            storageBackend={storageBackend}
            shortcutStatus={shortcutStatus}
            probe={probe}
            adapterStatuses={adapterStatuses}
            onRefreshProbe={onRefreshProbe}
            onOpenContrast={onOpenContrast}
          />
        }
      />
    </div>
  )
}
