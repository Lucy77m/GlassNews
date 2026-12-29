import { lazy, Suspense, useRef, useState, type RefObject } from 'react'
import type { ToastFn } from '@/lib/toast-store'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { ErrorBoundary } from '@/components/common/ErrorBoundary'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { BackendSyncStatus, SourceAdapterStatus } from '@/contracts/backend'
import type { NetworkMode, Platform, TopicCluster } from '@/contracts/glassnews'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { cn } from '@/lib/utils'
import type { PlatformStorageBackend } from '@/platform'
import type { SettingsSectionId, DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { resetScope } from '@/settings/reset-scope'
import { SETTINGS_SECTION_I18N_KEYS } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { type CredentialSummaryView, resetSection } from '@/settings/store'
import { SettingsInspector } from './inspector/SettingsInspector'
import { AppearanceColumn } from './sections/AppearanceColumn'
import type { SettingsSearchTarget } from './SettingsSearchBar'
import { SettingsOverlayNavigation } from './SettingsOverlayNavigation'
import { SettingsOverlayFooter } from './SettingsOverlayFooter'
import { useSettingsFocusAnchor, type SettingsFocusAnchor } from './useSettingsFocusAnchor'
import type { SettingsFocusRequest } from '@/app/hooks/useSettingsPanelNavigation'

const SourcesSection = lazy(() => import('./sections/SourcesSection').then((m) => ({ default: m.SourcesSection })))
const ByokSection = lazy(() => import('./sections/ByokSection').then((m) => ({ default: m.ByokSection })))
const AutomationColumn = lazy(() => import('./sections/AutomationColumn').then((m) => ({ default: m.AutomationColumn })))
const OpticsDiagnosticsSection = lazy(() => import('./sections/OpticsDiagnosticsSection').then((m) => ({ default: m.OpticsDiagnosticsSection })))

/** Sits next to the page content so it only looks for the anchor once a lazily loaded page is there. */
function SettingsFocusTarget({ scrollRef, target }: { scrollRef: RefObject<HTMLElement | null>; target?: SettingsFocusAnchor }) {
  useSettingsFocusAnchor(scrollRef, target)
  return null
}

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
  settingsNav?: HTMLDivElement | null
  rightRailCollapsed?: boolean
  exiting?: boolean
  onOpenContrast: () => void
  onClose: () => void
  onToast: ToastFn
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
  settingsNav, rightRailCollapsed = false,
  exiting = false,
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
  const { t } = useI18n()
  const [previewAppearance, setPreviewAppearance] = useState<
    Partial<SettingsV1['appearance']> | null
  >(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [searchTarget, setSearchTarget] = useState<(SettingsSearchTarget & SettingsFocusAnchor) | null>(null)
  const nextSearchNonce = useRef(0)
  const settingsScrollRef = useRef<HTMLDivElement | null>(null)
  const [prevSection, setPrevSection] = useState(section)
  if (prevSection !== section) {
    setPrevSection(section)
    setConfirmReset(false)
    if (searchTarget && searchTarget.section !== section) setSearchTarget(null)
  }

  const matchingExternal = externalFocusRequest?.section === section ? externalFocusRequest : undefined
  const matchingSearch = searchTarget?.section === section ? searchTarget : undefined
  const focusAnchor = !exiting ? matchingExternal ?? matchingSearch : undefined

  const showPreview = section === 'appearance'
  const centered = rightRailCollapsed || !showPreview
  const scope = resetScope(section)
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

  const selectSection = (next: SettingsSectionId) => {
    setPreviewAppearance(null)
    onSectionChange(next)
  }
  const resetCurrentSection = () => {
    setPreviewAppearance(null)
    setConfirmReset(false)
    if (section === 'diagnostics') return
    resetSection(section)
    const restored = t('settings.defaultSettingsRestored', { currentSectionLabel })
    onToast(scope?.kept ? `${restored} · ${t(scope.kept)}` : restored, 'success')
  }

  const renderSettingsContent = () => (
    <div className="relative flex min-h-0 flex-1 flex-col">
    <div ref={settingsScrollRef} data-settings-scroll="" className="@container/settings min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-[var(--gn-pane-x)] pt-5 pb-[var(--gn-pane-b)]">
      <ErrorBoundary key={section}>
      <div data-settings-anchor={`section-${section}`} className={cn(centered && 'mx-auto w-full max-w-[840px]')}>
        <Suspense fallback={<p role="status" className="gn-caption text-[var(--ink-muted)]">{t('common.loading')}</p>}>
        {section === 'appearance' && (
          <AppearanceColumn settings={settings} onPreviewChange={setPreviewAppearance} focusAnchor={focusAnchor} />
        )}

        {section === 'byok' && (
          <ByokSection
            settings={settings}
            credentials={credentials}
            storageBackend={storageBackend}
            onToast={onToast}
            focusAnchor={focusAnchor}
          />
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

        {section === 'automation' && (
          <AutomationColumn
            settings={settings}
            shortcutStatus={shortcutStatus}
            storageBackend={storageBackend}
            onToast={onToast}
            focusAnchor={focusAnchor}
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
            focusAnchor={focusAnchor}
          />
        )}
        <SettingsFocusTarget scrollRef={settingsScrollRef} target={focusAnchor} />
        </Suspense>
      </div>
      </ErrorBoundary>
    </div>
    <ScrollToTopButton className="gn-settings-top" scrollRef={settingsScrollRef} resetKey={section} />
    </div>
  )

  return (
    <div
      role="region"
      aria-label={t('shell.settings')}
      className={cn(
        'absolute inset-0 z-20 overflow-hidden gn-shell-backdrop',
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
            <SettingsOverlayNavigation settingsNav={settingsNav}
              section={section}
              settings={settings}
              centered={centered}
              onSectionChange={selectSection}
              onSearchSelect={handleSearchSelect}
            />

            {renderSettingsContent()}

            <SettingsOverlayFooter
              section={section}
              centered={centered}
              confirmReset={confirmReset}
              onConfirmResetChange={setConfirmReset}
              onReset={resetCurrentSection}
              onClose={onClose}
            />
          </section>
        }
        rail={showPreview ? (
          <SettingsInspector
            settings={settings}
            previewAppearance={previewAppearance}
            cluster={cluster}
            onOpenContrast={onOpenContrast}
          />
        ) : null}
      />
    </div>
  )
}
