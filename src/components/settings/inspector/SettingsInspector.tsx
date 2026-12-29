import { Badge } from '@/components/common/Badge'
import { SectionSummaryCard } from './SectionSummaryCard'
import { summaryTitles, type SummarySection } from './section-summary-titles'
import { formatShare } from '@/lib/cluster-metrics'
import { useState, type ReactNode } from 'react'
import { CheckCircle2, KeyRound, Keyboard, Lock, RefreshCw, ShieldCheck } from 'lucide-react'
import { MODEL_SLOT_KEYS, resolveModelSlotReadiness, summariseModelSlots } from '@/core/model-slot-pure'
import { hasBilingualTopic } from '@/core/state-honesty-pure'
import { TemperatureSpectrumBar } from '@/components/charts/TemperatureSpectrumBar'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { GlassTabs } from '@/components/liquid-glass'
import type { SourceAdapterStatus } from '@/contracts/backend'
import type { TopicCluster } from '@/contracts/glassnews'
import { computeRegionMetrics, getClusterCategoryTheme } from '@/lib/cluster-metrics'
import type { LiquidGlassProbe } from '@/lib/liquid-glass-probe'
import { cn } from '@/lib/utils'
import type { PlatformStorageBackend } from '@/platform'
import { computeEffectiveMinFontPx, formatAcceleratorForDisplay } from '@/settings/defaults'
import {
  CN_ADAPTER_CATALOG,
  GLOBAL_ADAPTER_CATALOG,
  type SettingsSectionId,
  type DesktopSettingsV1 as SettingsV1,
  type SlotKey,
} from '@/settings/schema'
import type { CredentialSummaryView } from '@/settings/store'
import { paperSpec } from '@/styles/desk-papers'
import { currentPaper } from '@/settings/apply'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const SAMPLE_CLUSTER: TopicCluster = {
  id: 'proof-sample',
  get headline() { return tr('settings.openSourceInferenceEngineThroughput') },
  get neutralSummary() { return tr('settings.inThePast24Hours') },
  domainTheme: 'ai',
  get tags() { return [tr('settings.openSourceReasoning'), tr('settings.benchmark')] },
  heatIndex: 88,
  temperatureGapScore: 74,
  get temperatureGapLabel() { return tr('settings.chineseFocusesOnImplementationCost') },
  sparkline24h: [20, 28, 35, 42, 60, 74, 88],
  cnStances: [
    {
      platform: 'zhihu',
      region: 'cn',
      sentimentScore: 0.34,
      heatShare: 58,
      get stanceSummary() { return tr('settings.payAttentionToTheSignificant') },
      representativeQuotes: [
        {
          get text() { return tr('settings.ifHighConcurrencyCanBe') },
          sourceId: 'S1',
          url: 'https://example.com/s1',
        },
      ],
    },
  ],
  enStances: [
    {
      platform: 'hn',
      region: 'en',
      sentimentScore: -0.18,
      heatShare: 42,
      get stanceSummary() { return tr('settings.requiresTheDisclosureOfFull') },
      representativeQuotes: [
        {
          text: 'Need full p99 tail latency curves before calling it a production win.',
          sourceId: 'S2',
          url: 'https://example.com/s2',
        },
      ],
    },
  ],
  sources: [
    {
      id: 'S1',
      platform: 'zhihu',
      region: 'cn',
      get title() { return tr('settings.localTestNotes') },
      get excerpt() { return tr('settings.summaryOfSingleCardThroughput') },
      url: 'https://example.com/s1',
      publishedAt: new Date().toISOString(),
      engagementScore: 84,
      sentiment: 'positive',
    },
    {
      id: 'S2',
      platform: 'hn',
      region: 'en',
      title: 'Latency reproducibility thread',
      excerpt: 'Benchmark methodology discussion.',
      url: 'https://example.com/s2',
      publishedAt: new Date().toISOString(),
      engagementScore: 79,
      sentiment: 'mixed',
    },
  ],
  hasDebate: true,
  hasSwarm: true,
  updatedAt: new Date().toISOString(),
}

type SettingsInspectorProps = {
  section: SettingsSectionId
  settings: SettingsV1
  previewAppearance: Partial<SettingsV1['appearance']> | null
  cluster: TopicCluster | null
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
  shortcutStatus: { activeAccelerator: string; error?: string }
  probe: LiquidGlassProbe | null
  adapterStatuses?: SourceAdapterStatus[]
  onRefreshProbe: () => void
  onOpenContrast: () => void
}

const contextTitleKeys = {
  byok: 'settings.modelConfigurationOverview',
  sources: 'settings.sourceCoverageStatistics',
  shortcuts: 'settings.shortcutKeyStatus',
  diagnostics: 'settings.showPerformanceStatus',
} as const

function inspectorMode(section: SettingsSectionId, requestedProof: SettingsSectionId | null) {
  if (Object.hasOwn(summaryTitles, section)) {
    const summary = section as SummarySection
    return { body: summary, contextToggle: false, showProof: false, title: summaryTitles[summary] }
  }
  if (Object.hasOwn(contextTitleKeys, section)) {
    const context = section as keyof typeof contextTitleKeys
    if (section !== requestedProof) return { body: context, contextToggle: true, showProof: false, title: contextTitleKeys[context] }
    return { body: 'proof' as const, contextToggle: true, showProof: true, title: 'settings.layoutRealTimePreview' as const }
  }
  return { body: 'proof' as const, contextToggle: false, showProof: true, title: 'settings.layoutRealTimePreview' as const }
}

function InspectorBody({ mode, sample, sampleToggle, settings, previewAppearance, cluster, credentials, storageBackend, shortcutStatus, probe, adapterStatuses = [], onRefreshProbe, onOpenContrast }: SettingsInspectorProps & {
  mode: ReturnType<typeof inspectorMode>['body']
  sample: boolean
  sampleToggle?: ReactNode
}) {
  switch (mode) {
    case 'reading':
    case 'agent':
    case 'automation': return <SectionSummaryCard section={mode} settings={settings} />
    case 'byok': return <ByokTopologyCard settings={settings} credentials={credentials} storageBackend={storageBackend} />
    case 'sources': return <SourcesCoverageCard settings={settings} adapterStatuses={adapterStatuses} />
    case 'shortcuts': return <ShortcutsOverviewCard settings={settings} shortcutStatus={shortcutStatus} storageBackend={storageBackend} />
    case 'diagnostics': return <OpticsLoadCard probe={probe} settings={settings} onRefreshProbe={onRefreshProbe} />
    case 'proof': return <BroadsheetProofCard sample={sample} toolbar={sampleToggle} settings={settings} previewAppearance={previewAppearance} liveCluster={cluster} onOpenContrast={onOpenContrast} />
  }
}

export function SettingsInspector(props: SettingsInspectorProps) {
  const { section, previewAppearance } = props
  const { t } = useI18n()
  const [proofSection, setProofSection] = useState<SettingsSectionId | null>(null)
  const [sampleSection, setSampleSection] = useState<SettingsSectionId | null>(null)
  const sample = sampleSection === section
  const { body, contextToggle, showProof, title } = inspectorMode(section, proofSection)
  const renderProofToggle = () => (
    contextToggle && (
      <GlassTabs
        aria-label={t('settings.rightColumnViewSwitch')}
        size="sm"
        value={showProof ? 'proof' : 'context'}
        onValueChange={(v) => setProofSection(v === 'proof' ? section : null)}
        options={[
          { value: 'context', label: t('settings.currentOverview') },
          { value: 'proof', label: t('settings.layoutPreview') },
        ]}
        className="bg-[var(--segment-track)]"
        highlightClassName="bg-[var(--surface)] shadow-[var(--segment-shadow)]"
      />
    )
  )

  const sampleToggle = showProof && (
    <EditorialButton size="sm" className="text-[var(--accent)]" onClick={() => setSampleSection(sample ? null : section)}>
      {t(sample ? 'settings.previewWithCurrentIssue' : 'settings.cutToSampleEssay')}
    </EditorialButton>
  )

  return (
    <RailColumn
      ariaLabel={t('settings.previewAndStatusBarOn')}
      header={
        <>
          <div className="gn-ui flex items-center gap-2 font-semibold text-[var(--ink)]">
            <h2>{t(title)}</h2>
            {previewAppearance && showProof && (
              <Badge tone="accent" className="px-2">{t('settings.previewing2')}</Badge>
            )}
          </div>

          {contextToggle ? renderProofToggle() : sampleToggle}
        </>
      }
    >
      <InspectorBody {...props} mode={body} sample={sample} sampleToggle={contextToggle && sampleToggle} />
    </RailColumn>
  )
}

function BroadsheetProofCard({
  sample,
  toolbar,
  settings,
  previewAppearance,
  liveCluster,
  onOpenContrast,
}: {
  sample: boolean
  /** Only when the heading row already holds the overview tabs. */
  toolbar?: ReactNode
  settings: SettingsV1
  previewAppearance: Partial<SettingsV1['appearance']> | null
  liveCluster: TopicCluster | null
  onOpenContrast: () => void
}) {
  const { t } = useI18n()

  const effective = { ...settings.appearance, ...previewAppearance }
  const activePaper = paperSpec(currentPaper(effective))
  const targetCluster = !sample && liveCluster ? liveCluster : SAMPLE_CLUSTER
  const theme = getClusterCategoryTheme(targetCluster)
  const metrics = computeRegionMetrics(targetCluster)
  const minFont = computeEffectiveMinFontPx(effective.fontScale)

  return (
    <div className="space-y-4">
      {toolbar && <div className="flex justify-end">{toolbar}</div>}

      <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--sheet)] p-5 shadow-[var(--shadow-card)]">
        <div className="gn-meta flex items-center justify-between border-b border-[var(--rule)] pb-2 text-[var(--ink-subtle)] tabular-nums">
          <span className="font-semibold text-[var(--accent)]">{theme.label}{' '}{t('settings.preview')}</span>
          {hasBilingualTopic(targetCluster) && (
            <span>{t('common.temperatureDifference')}{' '}{targetCluster.temperatureGapScore}/100</span>
          )}
        </div>

        <h3
          className="font-editorial mt-3 font-semibold tracking-[-0.02em] text-[var(--ink)]"
          style={{
            fontSize: `max(12px, calc(21px * ${effective.fontScale}))`,
            lineHeight: 1.25,
          }}
        >
          {targetCluster.headline}
        </h3>

        <p
          className="mt-2.5 text-[var(--ink-muted)]"
          style={{
            fontSize: `max(12px, calc(14px * ${effective.fontScale}))`,
            lineHeight: effective.bodyLeading,
            maxWidth: `${effective.measureCh}ch`,
          }}
        >
          {targetCluster.neutralSummary}
        </p>

        <div className="mt-4 border-y border-[var(--rule)] py-3">
          <TemperatureSpectrumBar
            cluster={targetCluster}
            onOpenContrast={onOpenContrast}
            variant="card"
          />
        </div>

        <div className="mt-3 divide-y divide-[var(--rule)]">
          <div className="gn-row-py first:pt-1">
            <div className="gn-meta font-semibold text-[var(--accent)]">{t('settings.chinesePerspective')}{' '}{formatShare(metrics.cnSharePct)}
            </div>
            <p className="gn-prose mt-1 text-[var(--ink)]">{metrics.leadCnQuote?.text ?? t('settings.thereIsCurrentlyNoTraceable')}</p>
          </div>
          <div className="gn-row-py last:pb-1">
            <div className="gn-meta font-semibold text-[var(--ink-muted)]">{t('settings.englishPerspective')}{' '}{formatShare(metrics.enSharePct)}
            </div>
            <p className="font-quote gn-prose mt-1 italic text-[var(--ink)]">
              {metrics.leadEnQuote?.text ?? t('settings.thereIsCurrentlyNoTraceable2')}
            </p>
          </div>
        </div>
      </div>

      <div className="gn-panel gn-meta grid grid-cols-2 gap-3 p-3.5 tabular-nums">
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.paperInk')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {activePaper.label} · {activePaper.inkLabel}
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.zoomBottomLine')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {Math.round(effective.fontScale * 100)}% · ≥{minFont.toFixed(1)}px
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.lineHeightLineWidth')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {effective.bodyLeading} · {effective.measureCh}ch
          </div>
        </div>
        <div>
          <div className="text-[var(--ink-subtle)]">{t('settings.interfaceDensity')}</div>
          <div className="mt-0.5 font-semibold text-[var(--ink)]">
            {effective.density === 'compact'
              ? t('settings.compact')
              : effective.density === 'relaxed'
                ? t('settings.stretch')
                : t('settings.standard')}
          </div>
        </div>
      </div>
    </div>
  )
}

const SLOT_LABELS: Array<{ key: SlotKey; label: string }> = [
  { key: 'clusterModel', get label() { return tr('settings.hotSpotClassificationAndTemperature') } },
  { key: 'translateModel', get label() { return tr('settings.foreignLanguageNewsTranslation') } },
  { key: 'fastDebateModel', get label() { return tr('common.multiPartyResearchAndJudgment') } },
  { key: 'swarmAgentModel', get label() { return tr('common.trendDeduction') } },
  { key: 'reportModel', get label() { return tr('settings.summaryAndReview') } },
]

function ByokTopologyCard({
  settings,
  credentials,
  storageBackend,
}: {
  settings: SettingsV1
  credentials: Record<string, CredentialSummaryView>
  storageBackend: PlatformStorageBackend
}) {
  const { t } = useI18n()

  const { byok, translation } = settings
  const providerById = new Map(byok.providers.map((p) => [p.id, p]))
  const slotSummary = summariseModelSlots(byok, credentials)
  const deeplConfigured = Boolean(credentials.deepl?.configured)

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3 p-4">
        <div className="gn-caption flex items-center justify-between">
          <span className="font-semibold text-[var(--ink)]">{t('settings.modelSettingsForEachLink')}</span>
          <Badge tone="positive" className="px-2 tabular-nums">
            {slotSummary.readyCount}/{MODEL_SLOT_KEYS.length}{' '}{t('settings.slotsReady')}</Badge>
        </div>

        <div className="divide-y divide-[var(--rule)]">
          {SLOT_LABELS.map(({ key, label }) => {
            const slot = byok.slots[key]
            const readiness = resolveModelSlotReadiness(byok, credentials, key)
            const prov = providerById.get(slot.providerId)
            const hasAuth = readiness.ready
            const statusLabel = readiness.isOllama
              ? t('settings.ollamaLocalNoKeyHint')
              : readiness.ready
                ? t('settings.keySaved')
                : readiness.reason === 'provider_missing'
                  ? t('settings.slotProviderMissing')
                  : readiness.reason === 'provider_disabled'
                    ? t('settings.slotProviderDisabled')
                    : t('settings.keyToBeFilledIn')
            return (
              <div key={key} className="gn-caption py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ink)]">{label}</span>
                  <span
                    className={cn(
                      'gn-meta inline-flex items-center gap-1 font-medium',
                      hasAuth ? 'text-[var(--pine)]' : 'text-[var(--amber)]',
                    )}
                  >
                    {hasAuth ? <Lock size={14} /> : <KeyRound size={14} />}
                    <span>{statusLabel}</span>
                  </span>
                </div>
                <div className="gn-meta mt-1 truncate font-mono text-[var(--ink-muted)]">
                  {readiness.providerName || prov?.name || slot.providerId} → {slot.model}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <div className="gn-panel gn-caption space-y-2 p-4 tabular-nums">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <ShieldCheck size={14} className="text-[var(--pine)]" />
          <span>{t('settings.feesAndSecurity')}</span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>{t('settings.keyStorageMethod')}</span>
          <span className="font-medium text-[var(--ink)]">
            {storageBackend === 'electron-ipc' ? t('settings.systemKeychainEncryption') : t('settings.thisSessionOnly')}
          </span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>{t('settings.determineTheDefaultNumberOf')}</span>
          <span className="font-medium text-[var(--ink)]">{byok.debateMaxRounds}{' '}{t('settings.wheel')}</span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>{t('settings.currentTranslationChannel')}</span>
          <span className="font-medium text-[var(--ink)]">
            {translation.engine === 'free-direct'
              ? t('settings.freeLiteralTranslationKeyless')
              : translation.engine === 'deepl'
                ? `DeepL (${deeplConfigured ? t('settings.keyAssigned') : t('settings.keyToBeFilledIn')})`
                : t('settings.aiRefinedTranslationLargeModel')}
          </span>
        </div>
        <div className="flex justify-between text-[var(--ink-muted)]">
          <span>{t('settings.theUpperLimitOfToken')}</span>
          <span className="font-medium text-[var(--ink)]">
            {byok.swarmTokenBudget.toLocaleString()} tokens
          </span>
        </div>
      </div>
    </div>
  )
}

function SourcesCoverageCard({
  settings,
  adapterStatuses,
}: {
  settings: SettingsV1
  adapterStatuses: SourceAdapterStatus[]
}) {
  const { t } = useI18n()

  const s = settings.sources
  const enabledCnCount = CN_ADAPTER_CATALOG.filter(
    (item) => s.enabledAdapters[item.id] ?? item.defaultEnabled,
  ).length + s.cnRssPresets.filter((item) => item.enabled).length
  const enabledGlobalCount = GLOBAL_ADAPTER_CATALOG.filter(
    (item) => s.enabledAdapters[item.id] ?? item.defaultEnabled,
  ).length
  const enabledPresetRssCount = s.globalRssPresets.filter((item) => item.enabled).length
  const visibleStatuses =
    s.networkMode === 'global'
      ? adapterStatuses
      : adapterStatuses.filter((item) => item.networkTier === 'cn-direct')
  const healthyCount = visibleStatuses.filter(
    (item) =>
      item.enabled &&
      Boolean(item.lastSuccessAt) &&
      !item.lastError &&
      item.consecutiveFailures === 0,
  ).length
  const totalItems = visibleStatuses.reduce((sum, item) => sum + (item.itemCount || 0), 0)

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3 p-4 tabular-nums">
        <div className="gn-caption font-semibold text-[var(--ink)]">{t('settings.realTimeSourceCoverageStatistics')}</div>
        <div className="grid grid-cols-2 gap-3 border-t border-[var(--rule)] pt-3">
          {([
            ['r29.health.domestic', enabledCnCount], ['r29.health.global', enabledGlobalCount + enabledPresetRssCount],
            ['r29.health.recent', healthyCount], ['r29.health.items', totalItems],
          ] as const).map(([label, value]) => <dl key={label} className="rounded-[var(--r-sm)] border border-[var(--rule)] p-2">
            <dt className="gn-meta text-[var(--ink-subtle)]">{t(label)}</dt>
            <dd className="mt-0.5 gn-section-title font-bold text-[var(--ink)]">{value}</dd>
          </dl>)}
        </div>
        <div className="gn-caption space-y-1.5 border-t border-[var(--rule)] pt-3 text-[var(--ink-muted)]">
          <div className="flex justify-between">
            <span>{t('settings.networkMode')}</span>
            <span className="font-semibold text-[var(--ink)]">
              {s.networkMode === 'global' ? t('settings.globalSource') : t('settings.pureDomesticDirectConnection')}
            </span>
          </div>
          <div className="flex justify-between">
            <span>{t('settings.blockingWordsConcernWords')}</span>
            <span className="font-semibold text-[var(--ink)]">
              {s.mutedKeywords.length} / {s.boostKeywords.length}{' '}{t('settings.indivual')}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('settings.customRssFeed')}</span>
            <span className="font-semibold text-[var(--ink)]">{s.customRssUrls.length}{' '}{t('common.strip')}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('settings.updateFrequency')}</span>
            <span className="font-semibold text-[var(--ink)]">
              {s.refreshIntervalMin === 0 ? t('settings.manualOnly') : t('settings.everyMinutes', { refreshIntervalMin: s.refreshIntervalMin })}
            </span>
          </div>
        </div>
      </div>

      <div className="gn-panel gn-caption space-y-2 p-4 text-[var(--ink-muted)]">
        <div className="flex items-center gap-1.5 font-semibold text-[var(--ink)]">
          <CheckCircle2 size={14} className="text-[var(--pine)]" />
          <span>{t('settings.zeroKeyPrivacyInstructions')}</span>
        </div>
        <p className="leading-[1.6]">{t('settings.allDomesticHotSpotsAnd')}</p>
      </div>
    </div>
  )
}

function ShortcutsOverviewCard({
  settings,
  shortcutStatus,
  storageBackend,
}: {
  settings: SettingsV1
  shortcutStatus: { activeAccelerator: string; error?: string }
  storageBackend: PlatformStorageBackend
}) {
  const { t } = useI18n()

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'
  const activeDisplay = formatAcceleratorForDisplay(
    shortcutStatus.activeAccelerator || settings.shortcuts.globalCapture,
    isMac,
  )

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3 p-4 tabular-nums">
        <div className="flex items-center justify-between gap-2">
          <span className="gn-caption flex items-center gap-1.5 font-semibold text-[var(--ink)]">
            <Keyboard size={14} className="text-[var(--accent)]" />
            <span>{t('tray.capture')}</span>
          </span>
          <Badge
            className={cn(
              'gn-meta  px-2 py-0.5 font-medium',
              shortcutStatus.error
                ? 'bg-[var(--vermilion-soft)] text-[var(--vermilion)]'
                : 'bg-[var(--pine-soft)] text-[var(--pine)]',
            )}
          >
            {!shortcutStatus.activeAccelerator
              ? t('settings.onlyWorksWithinTheApp')
              : shortcutStatus.error
                ? t('settings.keepOriginalShortcutKeys')
                : storageBackend === 'electron-ipc'
                  ? t('settings.systemLevelRegistered')
                  : t('settings.validWithinThePage')}
          </Badge>
        </div>

        <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--paper)] px-3.5 py-2.5">
          <div className="gn-meta text-[var(--ink-subtle)]">
            {shortcutStatus.activeAccelerator ? t('settings.currentlyEffectiveKeyCombination') : t('settings.inAppShortcutKeys')}
          </div>
          <div className="mt-1.5">
            <kbd className="gn-kbd">{activeDisplay}</kbd>
          </div>
          {shortcutStatus.error && (
            <p className="gn-meta mt-2 text-[var(--vermilion)]">{shortcutStatus.error}</p>
          )}
        </div>
      </div>

      <div className="gn-panel gn-caption space-y-2 p-4">
        <div className="font-semibold text-[var(--ink)]">{t('settings.commonlyUsedNavigationShortcutKeys')}</div>
        <div className="divide-y divide-[var(--rule)]">
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>{t('settings.switchMainView')}</span>
            <kbd className="gn-kbd tabular-nums">1 – 5</kbd>
          </div>
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>{t('modals.turnSettingsOnOff')}</span>
            <kbd className="gn-kbd tabular-nums">{modKey} + ,</kbd>
          </div>
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>{t('settings.collapseLeftNavigationBar')}</span>
            <kbd className="gn-kbd tabular-nums">{modKey} + \</kbd>
          </div>
          <div className="flex items-center justify-between py-2 text-[var(--ink-muted)]">
            <span>{t('settings.collapseTheRightAuxiliaryColumn')}</span>
            <kbd className="gn-kbd tabular-nums">{isMac ? '⌘ ⇧ \\' : 'Ctrl + Shift + \\'}</kbd>
          </div>
          <div className="flex items-center justify-between pt-2 text-[var(--ink-muted)]">
            <span>{t('settings.closeTheCurrentFloatingLayer')}</span>
            <kbd className="gn-kbd">Esc</kbd>
          </div>
        </div>
      </div>
    </div>
  )
}

function OpticsLoadCard({
  probe,
  settings,
  onRefreshProbe,
}: {
  probe: LiquidGlassProbe | null
  settings: SettingsV1
  onRefreshProbe: () => void
}) {
  const { t } = useI18n()

  const hosts = probe?.activeHosts ?? 0
  const hostPct = Math.min(100, Math.round((hosts / 8) * 100))

  return (
    <div className="space-y-4">
      <div className="gn-panel space-y-3.5 p-4 tabular-nums">
        <div className="flex items-center justify-between">
          <span className="gn-caption font-semibold text-[var(--ink)]">{t('settings.showPerformanceStatus')}</span>
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={14} />}
            onClick={onRefreshProbe}
            className="text-[var(--accent)]"
          >{t('settings.refresh')}</EditorialButton>
        </div>

        <div>
          <div className="gn-meta flex justify-between text-[var(--ink-muted)]">
            <span>{t('settings.numberOfFrostedGlassControls')}</span>
            <span className="font-semibold text-[var(--ink)]">{hosts}{' '}{t('settings.8UpperLimit')}</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-[var(--r-sm)] bg-[var(--track-well)]">
            <div
              className={cn(
                'h-full rounded-[var(--r-sm)] transition-all',
                hosts > 8 ? 'bg-[var(--vermilion)]' : 'bg-[var(--accent)]',
              )}
              style={{ width: `${hostPct}%` }}
            />
          </div>
        </div>

        <div className="gn-caption divide-y divide-[var(--rule)] border-t border-[var(--rule)]">
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">{t('settings.graphicsRenderingStatus')}</span>
            <span
              className={probe?.webgl2 ? 'font-semibold text-[var(--pine)]' : 'font-semibold text-[var(--amber)]'}
              title={probe?.webgl2 ? t('settings.webgl2CanBeProvidedBy') : undefined}
            >
              {!probe ? t('settings.underDetection') : probe.webgl2 ? t('settings.webgl2IsAvailable') : t('settings.basicRenderingMode')}
            </span>
          </div>
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">{t('settings.interactiveControlRendering')}</span>
            <span className="font-semibold text-[var(--ink)]">
              {probe?.controlCanvases ?? 0}{' '}{t('settings.active')}{' '}{probe?.avgControlRenderMs ?? 0}{t('settings.msFrame')}</span>
          </div>
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">{t('settings.backgroundPauseControl')}</span>
            <span className="font-semibold text-[var(--ink)]">
              {probe?.backgroundHiddenHosts ?? 0}{' '}{t('settings.doesNotOccupyRenderingResources')}</span>
          </div>
          <div className="flex justify-between py-2">
            <span className="text-[var(--ink-muted)]">{t('settings.animationStrategy')}</span>
            <span className="font-semibold text-[var(--ink)]">
              {settings.motion.mode === 'off'
                ? t('settings.weakened')
                : probe?.reducedMotion
                  ? t('settings.followTheSystemWeakened')
                  : t('settings.standardAnimation')}
            </span>
          </div>
        </div>
      </div>

      <p className="gn-meta px-1 leading-[1.6] text-[var(--ink-subtle)]">{t('settings.theInterfaceEnablesTheFrosted')}</p>
    </div>
  )
}
