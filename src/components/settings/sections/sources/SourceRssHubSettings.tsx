import { useState } from 'react'
import { Plus } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { useI18n } from '@/i18n/useI18n'
import { buildRsshubRouteUrl, RSSHUB_ROUTE_TEMPLATES, type RsshubRouteTemplate } from '@/lib/rsshub-presets'
import { DEFAULT_SETTINGS, isValidHttpUrl } from '@/settings/defaults'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import { SettingRow } from '../../SettingRow'
import { useSourceUrlDraft } from './useSourceUrlDraft'

export function SourceRssHubSettings({ sources: s }: {
  sources: Pick<DesktopSettingsV1['sources'], 'externalRsshubUrl' | 'customRssUrls'>
}) {
  const { t } = useI18n()
  const [rsshubDraft, setRsshubDraft] = useSourceUrlDraft(s.externalRsshubUrl)
  const [rsshubError, setRsshubError] = useState<string | null>(null)
  const [rsshubTemplateId, setRsshubTemplateId] = useState(RSSHUB_ROUTE_TEMPLATES[0].id)
  const [rsshubParam, setRsshubParam] = useState('')
  const [rsshubNotice, setRsshubNotice] = useState<string | null>(null)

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

  return (
    <>
      <SettingRow
        label={t('settings.externalRsshubAddressOptional')}
        description={t('settings.ifYouWantToSubscribe')}
        modified={s.externalRsshubUrl !== DEFAULT_SETTINGS.sources.externalRsshubUrl}
        onReset={() => {
          setRsshubDraft('')
          setRsshubError(null)
          updateSettings((prev) => ({
            ...prev,
            sources: { ...prev.sources, externalRsshubUrl: '' },
          }))
        }}
      >
        <RssHubAddress {...{ t, rsshubDraft, setRsshubDraft, commitRsshub, rsshubError }} />
      </SettingRow>

      <RssHubTemplatePicker {...{ t, selectedRsshubTemplate, rsshubTemplateId, setRsshubTemplateId,
        rsshubParam, setRsshubParam, appendRsshubSubscription, rsshubNotice }} />
    </>
  )
}

function RssHubAddress({
  t,
  rsshubDraft,
  setRsshubDraft,
  commitRsshub,
  rsshubError,
}: {
  t: ReturnType<typeof useI18n>['t']
  rsshubDraft: string
  setRsshubDraft: (value: string) => void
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
          className="gn-input gn-meta h-8 min-w-0 flex-1 font-mono"
        />
        <EditorialButton variant="secondary" size="sm" onClick={commitRsshub}>{t('settings.application')}</EditorialButton>
      </div>
      {rsshubError && <div className="gn-meta text-[var(--vermilion)]">{rsshubError}</div>}
    </div>
  )
}

function RssHubTemplatePicker({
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
            icon={<Plus size={14} />}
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
