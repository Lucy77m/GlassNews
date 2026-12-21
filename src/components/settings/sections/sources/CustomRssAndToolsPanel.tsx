import { saveGeneratedFile } from '@/platform/save-generated-file'
import type { RsshubRouteTemplate } from '@/lib/rsshub-presets'
import { useEffect, useRef, useState } from 'react'
import { Download, Globe2, Plus, RefreshCw, Trash2, Upload, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { BackendSyncStatus } from '@/contracts/backend'
import { buildOpmlDocument, parseOpmlUrls } from '@/lib/opml'
import { buildRsshubRouteUrl, RSSHUB_ROUTE_TEMPLATES } from '@/lib/rsshub-presets'
import { DEFAULT_SETTINGS, isValidHttpUrl, isValidProxyUrl } from '@/settings/defaults'
import { type DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SegmentedControl } from '../../controls/SegmentedControl'
import { SettingRow } from '../../SettingRow'
import { ReclusterButton } from './ReclusterButton'
import { SourceHealthDetails } from './SourceHealthCheckupPanel'
import { sourceUrlKey } from '@/lib/source-url-key'
import { EditorialToggle } from '../../controls/EditorialToggle'
import { useI18n } from '@/i18n/useI18n'

export function CustomRssAndToolsPanel({
  settings, onSyncFeeds, syncingFeeds, syncStatuses, onToast, onRefresh, onProbe, probing,
}: {
  settings: SettingsV1
  onSyncFeeds: () => void
  syncingFeeds: boolean
  syncStatuses: BackendSyncStatus[]
  onToast: (message: string) => void
  onRefresh?: () => Promise<unknown>
  onProbe?: (url: string) => void
  probing: boolean
}) {
  const { t } = useI18n()
  const s = settings.sources
  const ds = DEFAULT_SETTINGS.sources

  const [rsshubDraft, setRsshubDraft] = useState(s.externalRsshubUrl)
  const [rsshubError, setRsshubError] = useState<string | null>(null)
  const [rsshubTemplateId, setRsshubTemplateId] = useState(RSSHUB_ROUTE_TEMPLATES[0].id)
  const [rsshubParam, setRsshubParam] = useState('')
  const [rsshubNotice, setRsshubNotice] = useState<string | null>(null)
  const [proxyDraft, setProxyDraft] = useState(s.customProxyUrl)
  const [proxyError, setProxyError] = useState<string | null>(null)
  const [newRssUrl, setNewRssUrl] = useState('')
  const [rssError, setRssError] = useState<string | null>(null)
  const [opmlNotice, setOpmlNotice] = useState<string | null>(null)
  const [confirmRemoveRssUrl, setConfirmRemoveRssUrl] = useState<string | null>(null)
  const [mutedInput, setMutedInput] = useState('')
  const [boostInput, setBoostInput] = useState('')
  const opmlInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setRsshubDraft(s.externalRsshubUrl)
  }, [s.externalRsshubUrl])

  useEffect(() => {
    setProxyDraft(s.customProxyUrl)
  }, [s.customProxyUrl])
  const addKeyword = (field: 'mutedKeywords' | 'boostKeywords', raw: string) => {
    const trimmed = raw.trim().slice(0, 60)
    if (!trimmed) return
    updateSettings((prev) => {
      const current = prev.sources[field]
      if (current.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
        return prev
      }
      return {
        ...prev,
        sources: {
          ...prev.sources,
          [field]: [...current, trimmed],
        },
      }
    })
    if (field === 'mutedKeywords') setMutedInput('')
    else setBoostInput('')
  }

  const removeKeyword = (field: 'mutedKeywords' | 'boostKeywords', keyword: string) => {
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        [field]: prev.sources[field].filter((item) => item !== keyword),
      },
    }))
  }

  const commitProxy = () => {
    const trimmed = proxyDraft.trim()
    if (!trimmed) {
      setProxyError(null)
      updateSettings((prev) => ({
        ...prev,
        sources: { ...prev.sources, customProxyUrl: '' },
      }))
      return
    }
    if (!isValidProxyUrl(trimmed)) {
      setProxyError(t('settings.pleaseEnterAValidHttp'))
      return
    }
    setProxyError(null)
    updateSettings((prev) => ({
      ...prev,
      sources: { ...prev.sources, customProxyUrl: trimmed },
    }))
  }
  const handleImportOpmlFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const xml = await file.text()
      const parsed = parseOpmlUrls(xml)
      if (parsed.length === 0) {
        setOpmlNotice(t('settings.noValidHttpHttpsSubscription'))
        return
      }
      const existing = new Set([
        ...s.customRssUrls,
        ...s.cnRssPresets.map((item) => item.url),
        ...s.globalRssPresets.map((item) => item.url),
      ])
      const additions = parsed.map((item) => item.url).filter((url) => !existing.has(url))
      if (additions.length === 0) {
        setOpmlNotice(t('settings.parsedToSubscriptionsAllOf', { length: parsed.length }))
        return
      }
      updateSettings((prev) => ({
        ...prev,
        sources: {
          ...prev.sources,
          customRssUrls: [...prev.sources.customRssUrls, ...additions],
        },
      }))
      setOpmlNotice(t('settings.newRssSubscriptionsHaveBeen', { length: additions.length }))
    } catch {
      setOpmlNotice(t('settings.failedToReadOpmlFile'))
    }
  }

  const handleExportOpml = async () => {
    const xml = buildOpmlDocument({
      cnRssPresets: s.cnRssPresets,
      globalRssPresets: s.globalRssPresets,
      customRssUrls: s.customRssUrls,
    })
    setOpmlNotice(null)
    const filename = `glassnews-feeds-${new Date().toISOString().slice(0, 10)}.opml`
    const result = await saveGeneratedFile(filename, xml)
    if (result === 'canceled') return
    if (result === 'failed') return setOpmlNotice(t('r21.opml.exportFailed'))
    setOpmlNotice(t('settings.exportedOpmlSubscriptionList'))
  }

  const selectedRsshubTemplate =
    RSSHUB_ROUTE_TEMPLATES.find((item) => item.id === rsshubTemplateId) ?? RSSHUB_ROUTE_TEMPLATES[0]

  const appendRsshubSubscription = (paramOverride?: string) => {
    const targetParam = (paramOverride ?? rsshubParam).trim()
    const base = rsshubDraft.trim() || s.externalRsshubUrl
    if (!isValidHttpUrl(base)) {
      setRsshubNotice(t('settings.pleaseFirstFillInAnd'))
      return
    }
    const builtUrl = buildRsshubRouteUrl(base, selectedRsshubTemplate.routeTemplate, targetParam)
    if (!builtUrl) {
      setRsshubNotice(t('settings.parametersCannotBeEmptyAnd'))
      return
    }
    if (s.customRssUrls.includes(builtUrl)) {
      setRsshubNotice(t('settings.theSubscriptionAlreadyExists', { builtUrl }))
      return
    }
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        externalRsshubUrl: base,
        customRssUrls: [...prev.sources.customRssUrls, builtUrl],
      },
    }))
    if (!paramOverride) setRsshubParam('')
    setRsshubNotice(t('settings.assembledAndAddedToCustom', { builtUrl }))
  }
  const commitRsshub = () => {
    const trimmed = rsshubDraft.trim()
    if (!trimmed) {
      setRsshubError(null)
      updateSettings((prev) => ({
        ...prev,
        sources: { ...prev.sources, externalRsshubUrl: '' },
      }))
      return
    }
    if (!isValidHttpUrl(trimmed)) {
      setRsshubError(t('settings.pleaseEnterAValidHttp2'))
      return
    }
    setRsshubError(null)
    updateSettings((prev) => ({
      ...prev,
      sources: { ...prev.sources, externalRsshubUrl: trimmed },
    }))
  }

  const addCustomRss = () => {
    const trimmed = newRssUrl.trim()
    if (!isValidHttpUrl(trimmed)) {
      setRssError(t('settings.pleaseEnterALegalHttp'))
      return
    }
    if (s.customRssUrls.includes(trimmed)) {
      setRssError(t('settings.theFeedAlreadyExists'))
      return
    }
    setRssError(null)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        customRssUrls: [...prev.sources.customRssUrls, trimmed],
      },
    }))
    setNewRssUrl('')
  }

  const removeCustomRss = (url: string) => {
    setConfirmRemoveRssUrl(null)
    updateSettings((prev) => ({
      ...prev,
      sources: {
        ...prev.sources,
        customRssUrls: prev.sources.customRssUrls.filter((u) => u !== url),
        disabledCustomRssUrls: prev.sources.disabledCustomRssUrls.filter((u) => u !== url),
      },
    }))
  }

  const disabledCustomRssUrlSet = new Set(s.disabledCustomRssUrls)

  return (
    <>
      <section data-settings-anchor="sources-keywords" aria-label={t('settings.zeroAiKeywordNoiseReduction')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.keywordFilteringAndPinningOnly')}</h2>

        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="gn-panel space-y-2.5 p-4">
            <div className="gn-caption font-semibold text-[var(--ink)]">{t('settings.blockWordsAutomaticallyHiddenWhen')}</div>
            <div className="flex gap-1.5">
              <input
                type="text"
                aria-label={t('settings.addBlockingWords')}
                value={mutedInput}
                onChange={(e) => setMutedInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addKeyword('mutedKeywords', mutedInput)
                }}
                placeholder={t('settings.enterTheKeywordAndPress')}
                className="gn-input gn-meta h-8 flex-1"
              />
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => addKeyword('mutedKeywords', mutedInput)}
              >{t('settings.addTo')}</EditorialButton>
            </div>
            {s.mutedKeywords.length === 0 ? (
              <p className="gn-meta text-[var(--ink-subtle)]">{t('settings.noBlockWordsYet')}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {s.mutedKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="gn-meta inline-flex items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[var(--ink)]"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      aria-label={t('settings.removeBlockWord', { kw })}
                      onClick={() => removeKeyword('mutedKeywords', kw)}
                      className="cursor-pointer text-[var(--ink-subtle)] hover:text-[var(--vermilion)]"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="gn-panel space-y-2.5 p-4">
            <div className="gn-caption font-semibold text-[var(--ink)]">{t('settings.wordsOfConcernHitThe')}</div>
            <div className="flex gap-1.5">
              <input
                type="text"
                aria-label={t('settings.addWordsOfConcern')}
                value={boostInput}
                onChange={(e) => setBoostInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') addKeyword('boostKeywords', boostInput)
                }}
                placeholder={t('settings.suchAsDeepseekChipsInterest')}
                className="gn-input gn-meta h-8 flex-1"
              />
              <EditorialButton
                variant="secondary"
                size="sm"
                onClick={() => addKeyword('boostKeywords', boostInput)}
              >{t('settings.addTo')}</EditorialButton>
            </div>
            {s.boostKeywords.length === 0 ? (
              <p className="gn-meta text-[var(--ink-subtle)]">{t('settings.noWordsOfInterestYet')}</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {s.boostKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="gn-meta inline-flex items-center gap-1 rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-medium text-[var(--accent)]"
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      aria-label={t('settings.removeWordOfConcern', { kw })}
                      onClick={() => removeKeyword('boostKeywords', kw)}
                      className="cursor-pointer hover:text-[var(--vermilion)]"
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <section aria-label={t('settings.updateFrequencyAndTopicMerging')}>
        <h2 className="gn-caption border-b border-[var(--rule-strong)] pb-1.5 font-semibold text-[var(--ink-muted)]">{t('settings.updateFrequencyAndTopicMerging')}</h2>

        <div>
          <SettingRow
            label={t('settings.automaticUpdateFrequency')}
            description={t('settings.determineTheFrequencyWithWhich')}
            modified={s.refreshIntervalMin !== ds.refreshIntervalMin}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, refreshIntervalMin: ds.refreshIntervalMin },
              }))
            }
          >
            <SegmentedControl
              ariaLabel={t('settings.automaticUpdateFrequency')}
              value={s.refreshIntervalMin}
              onChange={(refreshIntervalMin) =>
                updateSettings((prev) => ({
                  ...prev,
                  sources: { ...prev.sources, refreshIntervalMin },
                }))
              }
              options={[
                { value: 0, label: t('settings.manualOnly') },
                { value: 30, label: t('settings.every30Minutes') },
                { value: 60, label: t('settings.every1Hour') },
              ]}
            />
          </SettingRow>

          <SettingRow
            label={t('settings.aggregationSensitivityForTheSame')}
            description={t('settings.controlHowLooselySimilarHot')}
            modified={s.clusterSensitivity !== ds.clusterSensitivity}
            onReset={() =>
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, clusterSensitivity: ds.clusterSensitivity },
              }))
            }
          >
            <SegmentedControl
              ariaLabel={t('settings.aggregationSensitivityForTheSame')}
              value={s.clusterSensitivity}
              onChange={(clusterSensitivity) =>
                updateSettings((prev) => ({
                  ...prev,
                  sources: { ...prev.sources, clusterSensitivity },
                }))
              }
              options={[
                { value: 'conservative', label: t('settings.conservativeAggregation') },
                { value: 'balanced', label: t('settings.balance') },
                { value: 'sensitive', label: t('settings.sensitiveCapture') },
              ]}
            />
          </SettingRow>

          <SettingRow label={t('settings.localHotspotRecalculation')} description={t('settings.reorganizeRecentHotTopicsAccording')}>
            <ReclusterButton sensitivity={s.clusterSensitivity} onRefresh={onRefresh} onToast={onToast} />
          </SettingRow>

          <SettingRow
            label={t('settings.optionalLocalAgentLeaveBlank')}
            description={t('settings.theSystemNetworkProxyEnvironment')}
            modified={s.customProxyUrl !== ds.customProxyUrl}
            onReset={() => {
              setProxyDraft('')
              setProxyError(null)
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, customProxyUrl: '' },
              }))
            }}
          >
            {renderSourceProxy({ t, proxyDraft, setProxyDraft, commitProxy, proxyError })}
          </SettingRow>

          <SettingRow
            label={t('settings.externalRsshubAddressOptional')}
            description={t('settings.ifYouWantToSubscribe')}
            modified={s.externalRsshubUrl !== ds.externalRsshubUrl}
            onReset={() => {
              setRsshubDraft('')
              setRsshubError(null)
              updateSettings((prev) => ({
                ...prev,
                sources: { ...prev.sources, externalRsshubUrl: '' },
              }))
            }}
          >
            {renderRssHubAddress({ t, rsshubDraft, setRsshubDraft, commitRsshub, rsshubError })}
          </SettingRow>

          {renderRssHubTemplates({ t, selectedRsshubTemplate, rsshubTemplateId, setRsshubTemplateId, rsshubParam, setRsshubParam, appendRsshubSubscription, rsshubNotice })}
        </div>
      </section>

      <section data-settings-anchor="sources-custom" aria-label={t('settings.customRssSubscriptionList')}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule-strong)] pb-1.5">
          <div className="flex items-center gap-2">
            <Globe2 size={14} className="text-[var(--ink-muted)]" aria-hidden />
            <h2 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('settings.customRssAtomSubscription')}{s.customRssUrls.length})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={opmlInputRef}
              type="file"
              accept=".opml,.xml,text/xml,application/xml"
              className="hidden"
              onChange={(e) => {
                void handleImportOpmlFile(e.target.files?.[0])
                e.currentTarget.value = ''
              }}
            />
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<Upload size={12} />}
              onClick={() => opmlInputRef.current?.click()}
            >{t('settings.importOpml')}</EditorialButton>
            <EditorialButton
              variant="ghost"
              size="sm"
              icon={<Download size={12} />}
              onClick={handleExportOpml}
            >{t('settings.exportOpml')}</EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={13} className={syncingFeeds ? 'animate-spin' : undefined} />}
              onClick={onSyncFeeds}
              disabled={syncingFeeds || s.customRssUrls.length === 0}
            >
              {syncingFeeds ? t('settings.synchronizing') : t('settings.syncRss')}
            </EditorialButton>
          </div>
        </div>
        {opmlNotice && <div className="gn-meta mt-2 text-[var(--accent)]">{opmlNotice}</div>}

        <div className="mt-3 flex items-center gap-2">
          <input
            type="url"
            aria-label={t('settings.addRssSubscriptionAddress')}
            value={newRssUrl}
            onChange={(e) => setNewRssUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addCustomRss()
            }}
            placeholder="https://example.com/feed.xml"
            className="gn-input gn-meta h-8 flex-1 font-mono"
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Plus size={13} />}
            onClick={addCustomRss}
          >{t('settings.addSubscription')}</EditorialButton>
        </div>
        {rssError && <div className="gn-meta mt-1.5 text-[var(--vermilion)]">{rssError}</div>}

        {s.customRssUrls.length === 0 ? (
          <p className="gn-caption mt-3 text-[var(--ink-subtle)]">{t('settings.noCustomRssFeedHas')}</p>
        ) : (
          <div className="gn-panel mt-3 divide-y divide-[var(--rule)] px-3.5">
            {s.customRssUrls.map((url) => {
              const confirming = confirmRemoveRssUrl === url
              const status = syncStatuses.find((item) => sourceUrlKey(item.url) === sourceUrlKey(url))
              return (
                <div key={url} className="gn-caption flex items-center justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <span className="block truncate font-mono text-[var(--ink)]">{url}</span>
                    <SourceHealthDetails status={status} />
                    <span className="gn-meta mt-0.5 block text-[var(--ink-subtle)]">
                      {status?.lastSyncedAt
                        ? t('settings.lastSync', { v0: new Date(status.lastSyncedAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })
                        : t('settings.notSyncedSuccessfullyYet')}
                      {status?.lastError ? (
                        <span className="ml-2 text-[var(--vermilion)]">{t('settings.fail')}{' '}{status.lastError}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  {onProbe && (
                    <EditorialButton variant="ghost" size="sm" disabled={probing}
                      aria-label={t('settings.speedTest') + url} onClick={() => onProbe(url)}>{t('settings.speedTest2')}</EditorialButton>
                  )}
                  <EditorialToggle ariaLabel={t('settings.enableSubscription') + url} checked={!disabledCustomRssUrlSet.has(url)}
                    onChange={(enabled) => updateSettings((current) => ({
                      ...current,
                      sources: {
                        ...current.sources,
                        disabledCustomRssUrls: enabled
                          ? current.sources.disabledCustomRssUrls.filter((item) => item !== url)
                          : [...new Set([...current.sources.disabledCustomRssUrls, url])],
                      },
                    }))} />
                  {confirming ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <EditorialButton
                        variant="danger"
                        size="sm"
                        onClick={() => removeCustomRss(url)}
                      >{t('settings.confirmRemoval2')}</EditorialButton>
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmRemoveRssUrl(null)}
                      >{t('common.cancel')}</EditorialButton>
                    </div>
                  ) : (
                    <EditorialButton
                      variant="ghost"
                      size="sm"
                      aria-label={t('settings.removeSubscription', { url })}
                      icon={<Trash2 size={13} />}
                      onClick={() => setConfirmRemoveRssUrl(url)}
                      className="hover:bg-[var(--vermilion-soft)] hover:text-[var(--vermilion)]"
                    >{t('settings.remove2')}</EditorialButton>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}

function renderSourceProxy({
  t,
  proxyDraft,
  setProxyDraft,
  commitProxy,
  proxyError,
}: {
  t: ReturnType<typeof useI18n>['t']
  proxyDraft: string
  setProxyDraft: React.Dispatch<React.SetStateAction<string>>
  commitProxy: () => void
  proxyError: string | null
}) {
  return (
    <div className="w-[320px] max-w-full space-y-1">
      <div className="flex gap-1.5">
        <input
          type="url"
          aria-label={t('settings.optionalLocalProxyAddress')}
          value={proxyDraft}
          onChange={(e) => setProxyDraft(e.target.value)}
          onBlur={commitProxy}
          placeholder={t('settings.http127001')}
          className="gn-input gn-meta h-8 flex-1 font-mono"
        />
        <EditorialButton variant="secondary" size="sm" onClick={commitProxy}>{t('settings.application')}</EditorialButton>
      </div>
      {proxyError && <div className="gn-meta text-[var(--vermilion)]">{proxyError}</div>}
    </div>
  )
}

function renderRssHubAddress({
  t,
  rsshubDraft,
  setRsshubDraft,
  commitRsshub,
  rsshubError,
}: {
  t: ReturnType<typeof useI18n>['t']
  rsshubDraft: string
  setRsshubDraft: React.Dispatch<React.SetStateAction<string>>
  commitRsshub: () => void
  rsshubError: string | null
}) {
  return (
    <div className="w-[300px] max-w-full space-y-1">
      <div className="flex gap-1.5">
        <input
          type="url"
          aria-label={t('settings.customRsshubAddress')}
          value={rsshubDraft}
          onChange={(e) => setRsshubDraft(e.target.value)}
          onBlur={commitRsshub}
          placeholder={t('settings.httpsRsshubExampleComOptional')}
          className="gn-input gn-meta h-8 flex-1 font-mono"
        />
        <EditorialButton variant="secondary" size="sm" onClick={commitRsshub}>{t('settings.application')}</EditorialButton>
      </div>
      {rsshubError && <div className="gn-meta text-[var(--vermilion)]">{rsshubError}</div>}
    </div>
  )
}

function renderRssHubTemplates({
  t,
  selectedRsshubTemplate,
  rsshubTemplateId,
  setRsshubTemplateId,
  rsshubParam,
  setRsshubParam,
  appendRsshubSubscription,
  rsshubNotice,
}: {
  t: ReturnType<typeof useI18n>['t']
  selectedRsshubTemplate: RsshubRouteTemplate
  rsshubTemplateId: string
  setRsshubTemplateId: React.Dispatch<React.SetStateAction<string>>
  rsshubParam: string
  setRsshubParam: React.Dispatch<React.SetStateAction<string>>
  appendRsshubSubscription: (paramOverride?: string) => void
  rsshubNotice: string | null
}) {
  return (
    <SettingRow
      label={t('settings.rsshubQuickAssemblyOfCommonly')}
      description={selectedRsshubTemplate.hint}
    >
      <div className="w-[340px] max-w-full space-y-2">
        <div className="flex flex-wrap gap-1.5">
          <select
            aria-label={t('settings.selectRsshubRoutingTemplate')}
            value={rsshubTemplateId}
            onChange={(e) => setRsshubTemplateId(e.target.value)}
            className="gn-input gn-meta h-8 w-36"
          >
            {RSSHUB_ROUTE_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            aria-label={t('settings.rsshubRoutingParameters')}
            value={rsshubParam}
            onChange={(e) => setRsshubParam(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') appendRsshubSubscription()
            }}
            placeholder={selectedRsshubTemplate.placeholder}
            className="gn-input gn-meta h-8 min-w-[120px] flex-1 font-mono"
          />
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Plus size={12} />}
            onClick={() => appendRsshubSubscription()}
          >{t('settings.joinIn')}</EditorialButton>
        </div>
        {selectedRsshubTemplate.quickSamples && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="gn-meta text-[var(--ink-subtle)]">{t('settings.quick')}</span>
            {selectedRsshubTemplate.quickSamples.map((sample) => (
              <button
                key={sample.param}
                type="button"
                onClick={() => appendRsshubSubscription(sample.param)}
                className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[var(--ink-muted)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
              >
                {sample.label}
              </button>
            ))}
          </div>
        )}
        {rsshubNotice && <div className="gn-meta text-[var(--ink-muted)]">{rsshubNotice}</div>}
      </div>
    </SettingRow>
  )
}
