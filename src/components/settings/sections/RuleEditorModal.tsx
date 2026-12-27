import { useState } from 'react'
import type {
  AutomationRule,
  AutomationRuleConditions,
  WebhookChannelMeta,
} from '@/contracts/automation'
import type { LifecycleBadge } from '@/contracts/lifecycle'
import { emptyRuleActions, emptyRuleConditions } from '@/contracts/automation'
import type { TopicCategory } from '@/contracts/glassnews'
import { EditorialButton } from '@/components/common/EditorialButton'
import { SelectField, TextField } from '@/components/common/Field'
import { optionalAmount } from '@/lib/form-checks'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { CheckField, CheckGroup, SettingsDialog } from '../SettingsDialog'
import { RuleBacktestPanel } from './RuleBacktestPanel'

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

const AMOUNTS = [
  { key: 'minHeatIndex', label: 'settings.lowestHeat', inputMode: 'decimal' },
  { key: 'minPlatformCount', label: 'settings.minimumNumberOfPlatforms', inputMode: 'numeric' },
  { key: 'minTempGap', label: 'settings.minimumTemperatureDifferenceBetweenInside', inputMode: 'decimal' },
] as const
type AmountKey = typeof AMOUNTS[number]['key']

function formOf(rule: AutomationRule) {
  const conditions = rule.conditions ?? emptyRuleConditions()
  const amount = (value?: number) => value == null ? '' : String(value)
  return {
    name: rule.name,
    enabled: rule.enabled,
    matchMode: conditions.matchMode,
    keywords: conditions.keywords.join('，'),
    excludeKeywords: conditions.excludeKeywords.join('，'),
    platforms: conditions.platforms.join('，'),
    categories: conditions.categories,
    lifecycleStates: conditions.lifecycleStates,
    minHeatIndex: amount(conditions.minHeatIndex),
    minPlatformCount: amount(conditions.minPlatformCount),
    minTempGap: amount(conditions.minTempGap),
    actions: rule.actions ?? emptyRuleActions(),
  }
}
type RuleForm = ReturnType<typeof formOf>

/** The conditions as typed, and the amounts that are not numbers. */
function conditionsOf(form: RuleForm) {
  const amounts = AMOUNTS.map(({ key }) => [key, optionalAmount(form[key])] as const)
  const conditions: AutomationRuleConditions = {
    matchMode: form.matchMode,
    keywords: splitList(form.keywords),
    excludeKeywords: splitList(form.excludeKeywords),
    platforms: splitList(form.platforms),
    categories: form.categories,
    lifecycleStates: form.lifecycleStates,
    ...Object.fromEntries(amounts.filter(([, value]) => typeof value === 'number')),
  }
  return { conditions, wrong: amounts.filter(([, value]) => value === null).map(([key]) => key) }
}

const toggled = <T,>(list: T[], item: T) => list.includes(item) ? list.filter((other) => other !== item) : [...list, item]

export function RuleEditorModal({ rule, isNew, channels, onClose, onSave }: {
  rule: AutomationRule
  isNew: boolean
  channels: WebhookChannelMeta[]
  onClose: () => void
  onSave: (rule: AutomationRule) => void
}) {
  const { t } = useI18n()
  const [saved] = useState(() => formOf(rule))
  const [form, setForm] = useState(saved)
  const chosenChannels = new Set(form.actions.webhookChannelIds)
  const [errors, setErrors] = useState<Partial<Record<'name' | AmountKey, string>>>({})
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const { conditions, wrong } = conditionsOf(form)

  /** Editing a field clears only its own message. */
  const edit = <K extends keyof RuleForm>(key: K, value: RuleForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
    setErrors((prev) => ({ ...prev, [key]: undefined }))
  }

  const submit = () => {
    const name = form.name.trim()
    if (!name || wrong.length > 0) {
      setErrors({
        ...(name ? {} : { name: t('r31.form.ruleName') }),
        ...Object.fromEntries(wrong.map((key) => [key, t('r31.form.amount')])),
      })
      return
    }
    onSave({ ...rule, name, enabled: form.enabled, conditions, actions: form.actions, updatedAt: new Date().toISOString() })
  }

  return (
    <SettingsDialog label={t('settings.ruleEditor')} title={isNew ? t('settings.createANewAutomationRule') : t('settings.editAutomationRules')}
      dirty={dirty} onClose={onClose}
      action={<EditorialButton size="md" variant="primary" onClick={submit}>{t('settings.saveRule')}</EditorialButton>}>
      <TextField label={t('settings.ruleName')} value={form.name} error={errors.name} maxLength={80} onChange={(value) => edit('name', value)} />
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <SelectField label={t('settings.conditionCombination')} value={form.matchMode} onChange={(value) => edit('matchMode', value)}
          options={[{ value: 'all', label: t('settings.allSatisfiedAnd') }, { value: 'any', label: t('settings.eitherOneSatisfiesOr') }]} />
        <CheckField checked={form.enabled} onChange={(value) => edit('enabled', value)}>{t('settings.enableRules')}</CheckField>
      </div>
      <TextField label={t('settings.containKeywordsCommaSeparatedHit')} value={form.keywords} onChange={(value) => edit('keywords', value)} />
      <TextField label={t('settings.excludeKeywordsOneVoteTo')} value={form.excludeKeywords} onChange={(value) => edit('excludeKeywords', value)} />
      <TextField label={t('settings.limitedPlatformsMediaSeparatedBy')} value={form.platforms} onChange={(value) => edit('platforms', value)} />
      <CheckGroup label={t('settings.limitedClassification')}>
        {CATEGORY_OPTIONS.map((item) => (
          <CheckField key={item.id} checked={form.categories.includes(item.id)} onChange={() => edit('categories', toggled(form.categories, item.id))}>{item.label}</CheckField>
        ))}
      </CheckGroup>
      <CheckGroup label={t('settings.lifeCycleStatus')}>
        {LIFECYCLE_OPTIONS.map((item) => (
          <CheckField key={item.id} checked={form.lifecycleStates.includes(item.id)} onChange={() => edit('lifecycleStates', toggled(form.lifecycleStates, item.id))}>{item.label}</CheckField>
        ))}
      </CheckGroup>
      <div className="grid grid-cols-3 items-end gap-3">
        {AMOUNTS.map(({ key, label, inputMode }) => (
          <TextField key={key} label={t(label)} value={form[key]} error={errors[key]} inputMode={inputMode} onChange={(value) => edit(key, value)} />
        ))}
      </div>
      <CheckGroup label={t('settings.actionAfterHit')}>
        {([
          ['routeToChannel', t('settings.classifiedAsADynamicSmart')],
          ['promotedToSidebar', t('settings.pinToLeftNavigation')],
          ['pinBoost', t('settings.highlight')],
          ['mute', t('settings.silentBlocking')],
          ['autoBookmark', t('settings.automaticCollection')],
          ['autoOfflineCache', t('settings.automaticOfflineText3Articles')],
          ['desktopNotify', t('settings.desktopReminder')],
        ] as const).map(([key, label]) => (
          <CheckField key={key} checked={form.actions[key]} onChange={(value) => edit('actions', { ...form.actions, [key]: value })}>{label}</CheckField>
        ))}
      </CheckGroup>
      {channels.length > 0 && (
        <CheckGroup label={t('settings.pushToWebhookChannelAfter')}>
          {channels.map((channel) => (
            <CheckField key={channel.id} checked={chosenChannels.has(channel.id)}
              onChange={() => edit('actions', { ...form.actions, webhookChannelIds: toggled(form.actions.webhookChannelIds, channel.id) })}>{channel.name}</CheckField>
          ))}
        </CheckGroup>
      )}
      <RuleBacktestPanel ruleId={rule.id} draft={wrong.length ? null : { conditions, mute: form.actions.mute }} />
    </SettingsDialog>
  )
}
