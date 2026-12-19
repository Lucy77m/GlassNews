import { useDialogFocus } from '@/lib/use-dialog-focus'
import { useRef, useState } from 'react'
import type {
  AutomationRule,
  AutomationRuleActions,
  AutomationRuleConditions,
  WebhookChannelMeta,
} from '@/contracts/automation'
import type { LifecycleBadge } from '@/contracts/lifecycle'
import { emptyRuleActions, emptyRuleConditions } from '@/contracts/automation'
import type { TopicCategory } from '@/contracts/glassnews'
import { EditorialButton } from '@/components/common/EditorialButton'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

const CATEGORY_OPTIONS: Array<{ id: Exclude<TopicCategory, 'all'>; label: string }> = [
  { id: 'ai', get label() { return tr('settings.aiCircle') } },
  { id: 'hot', get label() { return tr('settings.comprehensiveHotList') } },
  { id: 'tech', get label() { return tr('settings.technologyAndDigital') } },
  { id: 'finance', get label() { return tr('settings.financialNews') } },
  { id: 'society', get label() { return tr('settings.societyAndPeopleSLivelihood') } },
  { id: 'culture', get label() { return tr('settings.entertainmentAndCommunity') } },
  { id: 'sports', get label() { return tr('settings.physicalEducation') } },
]

const LIFECYCLE_OPTIONS: Array<{ id: LifecycleBadge; label: string }> = [
  { id: 'new', get label() { return tr('settings.newToTheList') } },
  { id: 'surging', get label() { return tr('settings.soar') } },
  { id: 'evergreen', get label() { return tr('settings.evergreenList') } },
]

function splitList(raw: string): string[] {
  return raw.split(/[,，、;；\n]+/).map((item) => item.trim()).filter(Boolean)
}

export function RuleEditorModal({
  rule,
  isNew,
  channels,
  onClose,
  onSave,
}: {
  rule: AutomationRule
  isNew: boolean
  channels: WebhookChannelMeta[]
  onClose: () => void
  onSave: (rule: AutomationRule) => void
}) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  useDialogFocus(dialogRef, onClose)
  const initialConditions = rule.conditions ?? emptyRuleConditions()
  const initialActions = rule.actions ?? emptyRuleActions()
  const [name, setName] = useState(rule.name)
  const [enabled, setEnabled] = useState(rule.enabled)
  const [matchMode, setMatchMode] = useState<'all' | 'any'>(initialConditions.matchMode)
  const [keywords, setKeywords] = useState(() => initialConditions.keywords.join('，'))
  const [excludeKeywords, setExcludeKeywords] = useState(() => initialConditions.excludeKeywords.join('，'))
  const [platforms, setPlatforms] = useState(() => initialConditions.platforms.join('，'))
  const [categories, setCategories] = useState<Array<Exclude<TopicCategory, 'all'>>>(initialConditions.categories)
  const [lifecycleStates, setLifecycleStates] = useState<LifecycleBadge[]>(initialConditions.lifecycleStates)
  const [minHeatIndex, setMinHeatIndex] = useState(initialConditions.minHeatIndex == null ? '' : String(initialConditions.minHeatIndex))
  const [minPlatformCount, setMinPlatformCount] = useState(initialConditions.minPlatformCount == null ? '' : String(initialConditions.minPlatformCount))
  const [minTempGap, setMinTempGap] = useState(initialConditions.minTempGap == null ? '' : String(initialConditions.minTempGap))
  const [actions, setActions] = useState<AutomationRuleActions>(initialActions)

  const toggleCategory = (id: Exclude<TopicCategory, 'all'>) => {
    setCategories((prev) => prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id])
  }
  const toggleLifecycle = (id: LifecycleBadge) => {
    setLifecycleStates((prev) => prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id])
  }
  const toggleChannelId = (channelId: string) => {
    setActions((prev) => ({
      ...prev,
      webhookChannelIds: prev.webhookChannelIds.includes(channelId)
        ? prev.webhookChannelIds.filter((id) => id !== channelId)
        : [...prev.webhookChannelIds, channelId],
    }))
  }
  const toggleAction = (key: keyof Omit<AutomationRuleActions, 'webhookChannelIds'>) => {
    setActions((prev) => ({ ...prev, [key]: !prev[key] }))
  }
  const parseOptionalNumber = (raw: string): number | undefined => {
    const value = Number(raw)
    return raw.trim() !== '' && Number.isFinite(value) ? Math.max(0, value) : undefined
  }

  const submit = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    const conditions: AutomationRuleConditions = {
      matchMode,
      keywords: splitList(keywords),
      excludeKeywords: splitList(excludeKeywords),
      platforms: splitList(platforms),
      categories,
      lifecycleStates,
      ...(parseOptionalNumber(minHeatIndex) != null ? { minHeatIndex: parseOptionalNumber(minHeatIndex) } : {}),
      ...(parseOptionalNumber(minPlatformCount) != null ? { minPlatformCount: parseOptionalNumber(minPlatformCount) } : {}),
      ...(parseOptionalNumber(minTempGap) != null ? { minTempGap: parseOptionalNumber(minTempGap) } : {}),
    }
    onSave({ ...rule, name: trimmed, enabled, conditions, actions, updatedAt: new Date().toISOString() })
  }

  const webhookChannelIdSet = new Set(actions.webhookChannelIds)

  return (
    <dialog ref={dialogRef} open className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-black/35 p-4" aria-modal="true" aria-label={t('settings.ruleEditor')}>
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="gn-scroll-fade relative max-h-[86vh] w-full max-w-[640px] overflow-y-auto rounded-[18px] border border-[var(--rule)] bg-[var(--surface)] p-5 shadow-[var(--shadow-popover)]">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">
            {isNew ? t('settings.createANewAutomationRule') : t('settings.editAutomationRules')}
          </h2>
          <button type="button" onClick={onClose} className="gn-meta cursor-pointer text-[var(--ink-muted)] hover:text-[var(--ink)]">{t('common.close')}</button>
        </div>

        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.ruleName')}</span>
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
          </label>
          <div className="flex flex-wrap items-center gap-4">
            <label className="gn-caption flex items-center gap-2">
              <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />{' '}{t('settings.enableRules')}</label>
            <div className="gn-caption flex items-center gap-2">
              <span className="text-[var(--ink-muted)]">{t('settings.conditionCombination')}</span>
              <select value={matchMode} aria-label={t('settings.conditionCombination')} onChange={(event) => setMatchMode(event.target.value === 'any' ? 'any' : 'all')}
                className="rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1 text-[var(--ink)]">
                <option value="all">{t('settings.allSatisfiedAnd')}</option>
                <option value="any">{t('settings.eitherOneSatisfiesOr')}</option>
              </select>
            </div>
          </div>
          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.containKeywordsCommaSeparatedHit')}</span>
            <input value={keywords} onChange={(event) => setKeywords(event.target.value)}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
          </label>
          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.excludeKeywordsOneVoteTo')}</span>
            <input value={excludeKeywords} onChange={(event) => setExcludeKeywords(event.target.value)}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
          </label>
          <label className="block">
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.limitedPlatformsMediaSeparatedBy')}</span>
            <input value={platforms} onChange={(event) => setPlatforms(event.target.value)}
              className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2.5 py-1.5 text-[var(--ink)] outline-none" />
          </label>

          <div>
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.limitedClassification')}</span>
            <div className="mt-1 flex flex-wrap gap-2">
              {CATEGORY_OPTIONS.map((item) => (
                <label key={item.id} className="gn-meta flex items-center gap-1 text-[var(--ink)]">
                  <input type="checkbox" checked={categories.includes(item.id)} onChange={() => toggleCategory(item.id)} />
                  {item.label}
                </label>
              ))}
            </div>
          </div>
          <div>
            <span className="gn-meta text-[var(--ink-muted)]">{t('settings.lifeCycleStatus')}</span>
            <div className="mt-1 flex flex-wrap gap-2">
              {LIFECYCLE_OPTIONS.map((item) => (
                <label key={item.id} className="gn-meta flex items-center gap-1 text-[var(--ink)]">
                  <input type="checkbox" checked={lifecycleStates.includes(item.id)} onChange={() => toggleLifecycle(item.id)} />
                  {item.label}
                </label>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">{t('settings.lowestHeat')}</span>
              <input value={minHeatIndex} onChange={(event) => setMinHeatIndex(event.target.value)} inputMode="decimal"
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)] outline-none" />
            </label>
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">{t('settings.minimumNumberOfPlatforms')}</span>
              <input value={minPlatformCount} onChange={(event) => setMinPlatformCount(event.target.value)} inputMode="numeric"
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)] outline-none" />
            </label>
            <label className="block">
              <span className="gn-meta text-[var(--ink-muted)]">{t('settings.minimumTemperatureDifferenceBetweenInside')}</span>
              <input value={minTempGap} onChange={(event) => setMinTempGap(event.target.value)} inputMode="decimal"
                className="gn-caption mt-1 w-full rounded-[var(--r-sm)] border border-[var(--input-border)] bg-[var(--surface-tint)] px-2 py-1.5 text-[var(--ink)] outline-none" />
            </label>
          </div>

          <fieldset className="rounded-[var(--r-md)] border border-[var(--rule)] p-3">
            <legend className="gn-meta px-1 text-[var(--ink-muted)]">{t('settings.actionAfterHit')}</legend>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['routeToChannel', t('settings.classifiedAsADynamicSmart')],
                ['promotedToSidebar', t('settings.pinToLeftNavigation')],
                ['pinBoost', t('settings.highlight')],
                ['mute', t('settings.silentBlocking')],
                ['autoBookmark', t('settings.automaticCollection')],
                ['autoOfflineCache', t('settings.automaticOfflineText3Articles')],
                ['desktopNotify', t('settings.desktopReminder')],
              ] as const).map(([key, label]) => (
                <label key={key} className="gn-meta flex items-center gap-1.5 text-[var(--ink)]">
                  <input type="checkbox" checked={actions[key]} onChange={() => toggleAction(key)} />
                  {label}
                </label>
              ))}
            </div>
            {channels.length > 0 && (
              <div className="mt-3">
                <span className="gn-meta text-[var(--ink-muted)]">{t('settings.pushToWebhookChannelAfter')}</span>
                <div className="mt-1 flex flex-wrap gap-2">
                  {channels.map((channel) => (
                    <label key={channel.id} className="gn-meta flex items-center gap-1 text-[var(--ink)]">
                      <input type="checkbox" checked={webhookChannelIdSet.has(channel.id)}
                        onChange={() => toggleChannelId(channel.id)} />
                      {channel.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </fieldset>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <EditorialButton variant="ghost" size="sm" onClick={onClose}>{t('common.cancel')}</EditorialButton>
          <EditorialButton variant="primary" size="sm" onClick={submit} disabled={!name.trim()}>{t('settings.saveRule')}</EditorialButton>
        </div>
      </div>
    </dialog>
  )
}
