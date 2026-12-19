import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Bookmark,
  Clock,
  FilePlus2,
  FolderPlus,
  HardDriveDownload,
  Play,
  Plus,
  RefreshCw,
  Bell,
  Trash2,
  Pencil,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AutomationRuleTemplate } from '@/contracts/automation'
import {
  createMobileAutomationRuleFromTemplate,
  deleteMobileAutomationRule,
  evaluateMobileAutomationRulesAfterSync,
  listMobileAutomationRuleTemplates,
  listMobileAutomationRules,
  listMobileRuleMatchLogs,
  saveMobileAutomationRule,
  type MobileAutomationRule,
  type MobileAutomationRuleMatchLogView,
} from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import { MobileConfirmSheet } from './MobileConfirmSheet'
import { formatShortClock, type MobileTranslateFn } from './time-format'

type I18nKeyOf = Parameters<MobileTranslateFn>[0]

const TEMPLATE_KEYS: Record<string, { name: I18nKeyOf; desc: I18nKeyOf }> = {
  'ai-cross-platform': {
    name: 'mobile.a4.rules.template.aiCrossPlatform.name',
    desc: 'mobile.a4.rules.template.aiCrossPlatform.desc',
  },
  'cross-region-divergence': {
    name: 'mobile.a4.rules.template.crossRegionDivergence.name',
    desc: 'mobile.a4.rules.template.crossRegionDivergence.desc',
  },
  'macro-policy': {
    name: 'mobile.a4.rules.template.macroPolicy.name',
    desc: 'mobile.a4.rules.template.macroPolicy.desc',
  },
  'entertainment-mute': {
    name: 'mobile.a4.rules.template.entertainmentMute.name',
    desc: 'mobile.a4.rules.template.entertainmentMute.desc',
  },
}

const CATEGORY_OPTIONS: Array<{ id: string; labelKey: I18nKeyOf }> = [
  { id: 'ai', labelKey: 'mobile.hot.catAi' },
  { id: 'tech', labelKey: 'mobile.hot.catTech' },
  { id: 'finance', labelKey: 'mobile.hot.catFinance' },
  { id: 'society', labelKey: 'mobile.hot.catSociety' },
  { id: 'culture', labelKey: 'mobile.hot.catCulture' },
  { id: 'sports', labelKey: 'mobile.hot.catSports' },
  { id: 'hot', labelKey: 'mobile.a4.rules.categoryHot' },
]

interface ActionToggleDef {
  id: 'autoBookmark' | 'autoAddToDossier' | 'autoOfflineCache' | 'desktopNotify'
  labelKey: I18nKeyOf
  icon: typeof Bookmark
}

const ACTION_TOGGLES: ActionToggleDef[] = [
  { id: 'autoBookmark', labelKey: 'mobile.a4.rules.action.autoBookmark', icon: Bookmark },
  { id: 'autoAddToDossier', labelKey: 'mobile.a4.rules.action.autoAddToDossier', icon: FolderPlus },
  { id: 'autoOfflineCache', labelKey: 'mobile.a4.rules.action.autoOfflineCache', icon: HardDriveDownload },
  { id: 'desktopNotify', labelKey: 'mobile.a4.rules.action.desktopNotify', icon: Bell },
]

interface RuleFormState {
  id: string
  name: string
  templateId: string | null
  enabled: boolean
  matchMode: 'all' | 'any'
  keywords: string
  excludeKeywords: string
  categories: string[]
  platforms: string
  minHeat: string
  minPlatforms: string
  autoBookmark: boolean
  autoAddToDossier: boolean
  autoOfflineCache: boolean
  desktopNotify: boolean
  quietHoursStart: string
  quietHoursEnd: string
  cooldownMinutes: string
  dailyLimit: string
}

const EMPTY_FORM: RuleFormState = {
  id: '',
  name: '',
  templateId: null,
  enabled: true,
  matchMode: 'all',
  keywords: '',
  excludeKeywords: '',
  categories: [],
  platforms: '',
  minHeat: '',
  minPlatforms: '',
  autoBookmark: true,
  autoAddToDossier: false,
  autoOfflineCache: false,
  desktopNotify: true,
  quietHoursStart: '23:00',
  quietHoursEnd: '07:00',
  cooldownMinutes: '0',
  dailyLimit: '0',
}

function parseList(raw: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of raw.split(/[,\n]/)) {
    const clean = part.trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
  }
  return out
}

function ruleToForm(rule: MobileAutomationRule): RuleFormState {
  const c = rule.conditions
  return {
    id: rule.id,
    name: rule.name,
    templateId: rule.templateId,
    enabled: rule.enabled,
    matchMode: c.matchMode === 'any' ? 'any' : 'all',
    keywords: c.keywords.join(', '),
    excludeKeywords: c.excludeKeywords.join(', '),
    categories: [...c.categories],
    platforms: c.platforms.join(', '),
    minHeat: c.minHeatIndex && c.minHeatIndex > 0 ? String(c.minHeatIndex) : '',
    minPlatforms: c.minPlatformCount && c.minPlatformCount > 0 ? String(c.minPlatformCount) : '',
    autoBookmark: rule.actions.autoBookmark === true,
    autoAddToDossier: rule.actions.autoAddToDossier === true,
    autoOfflineCache: rule.actions.autoOfflineCache === true,
    desktopNotify: rule.actions.desktopNotify === true,
    quietHoursStart: rule.quietHoursStart || '23:00',
    quietHoursEnd: rule.quietHoursEnd || '07:00',
    cooldownMinutes: String(rule.cooldownMinutes || 0),
    dailyLimit: String(rule.dailyLimit || 0),
  }
}

function actionLabels(rule: MobileAutomationRule, t: MobileTranslateFn): string[] {
  const labels: string[] = []
  if (rule.actions.autoBookmark) labels.push(t('mobile.a4.rules.action.autoBookmark'))
  if (rule.actions.autoAddToDossier) labels.push(t('mobile.a4.rules.action.autoAddToDossier'))
  if (rule.actions.autoOfflineCache) labels.push(t('mobile.a4.rules.action.autoOfflineCache'))
  if (rule.actions.desktopNotify) labels.push(t('mobile.a4.rules.action.desktopNotify'))
  if (rule.actions.routeToChannel) labels.push(t('mobile.a4.rules.action.routeToChannel'))
  if (rule.actions.promotedToSidebar) labels.push(t('mobile.a4.rules.action.promotedToSidebar'))
  if (rule.actions.pinBoost) labels.push(t('mobile.a4.rules.action.pinBoost'))
  if (rule.actions.mute) labels.push(t('mobile.a4.rules.action.mute'))
  return labels
}

function conditionParts(rule: MobileAutomationRule, t: MobileTranslateFn): string[] {
  const c = rule.conditions
  const parts: string[] = [t(c.matchMode === 'any' ? 'mobile.a4.rules.matchAny' : 'mobile.a4.rules.matchAll')]
  if (c.keywords.length > 0) parts.push(c.keywords.join(' / '))
  if (c.excludeKeywords.length > 0) parts.push(`!${c.excludeKeywords.join(' / ')}`)
  if (c.categories.length > 0) parts.push(c.categories.join(' / '))
  if (c.platforms.length > 0) parts.push(c.platforms.join(' / '))
  if (c.minHeatIndex && c.minHeatIndex > 0) {
    parts.push(t('mobile.a4.smartChannels.heat', { value: c.minHeatIndex }))
  }
  if (c.minPlatformCount && c.minPlatformCount > 0) {
    parts.push(t('mobile.a4.smartChannels.sources', { count: c.minPlatformCount }))
  }
  return parts
}

interface MobileRulesViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onShowToast: (msg: string) => void
  onReloadSnapshot?: () => Promise<void>
}

/**
 * Stage A4 W5 — local If-Then rules workspace: one-tap templates, full condition/action
 * editor (quiet hours, cooldown, daily cap), match logs and manual run-now evaluation.
 */
export function MobileRulesView({ repo, t, onShowToast, onReloadSnapshot }: MobileRulesViewProps) {
  const templates = useMemo<AutomationRuleTemplate[]>(() => listMobileAutomationRuleTemplates(), [])
  const [rules, setRules] = useState<MobileAutomationRule[]>([])
  const [logs, setLogs] = useState<MobileAutomationRuleMatchLogView[]>([])
  const [formOpen, setFormOpen] = useState(false)
  const [form, setForm] = useState<RuleFormState>(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
  const [running, setRunning] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<MobileAutomationRule | null>(null)

  const reload = useCallback(async () => {
    if (!repo) {
      setRules([])
      setLogs([])
      return
    }
    const [nextRules, nextLogs] = await Promise.all([
      listMobileAutomationRules(repo),
      listMobileRuleMatchLogs(repo, undefined, 80),
    ])
    setRules(nextRules)
    setLogs(nextLogs)
  }, [repo])

  useEffect(() => {
    let active = true
    if (!repo) return
    void Promise.all([
      listMobileAutomationRules(repo),
      listMobileRuleMatchLogs(repo, undefined, 80),
    ]).then(([nextRules, nextLogs]) => {
      if (!active) return
      setRules(nextRules)
      setLogs(nextLogs)
    })
    return () => {
      active = false
    }
  }, [repo])

  const ruleNameById = useMemo(() => new Map(rules.map((r) => [r.id, r.name])), [rules])

  const openNew = () => {
    setForm({ ...EMPTY_FORM, quietHoursStart: '23:00', quietHoursEnd: '07:00' })
    setFormOpen(true)
  }

  const openEdit = (rule: MobileAutomationRule) => {
    setForm(ruleToForm(rule))
    setFormOpen(true)
  }

  const handleCreateFromTemplate = async (templateId: string) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      const res = await createMobileAutomationRuleFromTemplate(repo, templateId)
      if (!res.ok) {
        onShowToast(res.error ?? t('mobile.a4.rules.created'))
      } else {
        onShowToast(t(res.existed ? 'mobile.a4.rules.existed' : 'mobile.a4.rules.created'))
        await reload()
      }
    } finally {
      setBusy(false)
    }
  }

  const handleToggleRule = async (rule: MobileAutomationRule) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      await saveMobileAutomationRule(repo, { id: rule.id, name: rule.name, enabled: !rule.enabled })
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (!repo || busy) return
    const name = form.name.trim()
    if (!name) {
      onShowToast(t('mobile.a4.rules.nameRequired'))
      return
    }
    const existing = rules.find((r) => r.id === form.id) ?? null
    const minHeatRaw = Number(form.minHeat)
    const minPlatformsRaw = Number(form.minPlatforms)
    const baseActions = existing?.actions ?? {
      routeToChannel: false,
      promotedToSidebar: false,
      pinBoost: false,
      mute: false,
      autoBookmark: false,
      autoOfflineCache: false,
      desktopNotify: false,
      webhookChannelIds: [],
    }
    setBusy(true)
    try {
      const res = await saveMobileAutomationRule(repo, {
        ...(form.id ? { id: form.id } : {}),
        name,
        enabled: form.enabled,
        templateId: form.templateId,
        conditions: {
          matchMode: form.matchMode,
          keywords: parseList(form.keywords),
          excludeKeywords: parseList(form.excludeKeywords),
          categories: form.categories as NonNullable<MobileAutomationRule['conditions']['categories']>,
          platforms: parseList(form.platforms),
          lifecycleStates: existing?.conditions.lifecycleStates ?? [],
          ...(Number.isFinite(minHeatRaw) && minHeatRaw > 0
            ? { minHeatIndex: Math.min(100, Math.max(0, Math.round(minHeatRaw))) }
            : {}),
          ...(Number.isFinite(minPlatformsRaw) && minPlatformsRaw > 0
            ? { minPlatformCount: Math.min(20, Math.max(1, Math.round(minPlatformsRaw))) }
            : {}),
        },
        actions: {
          ...baseActions,
          autoBookmark: form.autoBookmark,
          autoAddToDossier: form.autoAddToDossier,
          autoOfflineCache: form.autoOfflineCache,
          desktopNotify: form.desktopNotify,
        },
        quietHoursStart: form.quietHoursStart,
        quietHoursEnd: form.quietHoursEnd,
        cooldownMinutes: Number(form.cooldownMinutes) || 0,
        dailyLimit: Number(form.dailyLimit) || 0,
      })
      if (!res.ok) {
        onShowToast(res.error ?? t('mobile.a4.rules.nameRequired'))
        return
      }
      onShowToast(t('mobile.a4.rules.saved'))
      setFormOpen(false)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!repo || !pendingDelete || busy) return
    const target = pendingDelete
    setPendingDelete(null)
    setBusy(true)
    try {
      await deleteMobileAutomationRule(repo, target.id)
      onShowToast(t('mobile.a4.rules.deleted'))
      if (form.id === target.id) setFormOpen(false)
      await reload()
    } finally {
      setBusy(false)
    }
  }

  const handleRunNow = async () => {
    if (!repo || running) return
    setRunning(true)
    try {
      const summary = await evaluateMobileAutomationRulesAfterSync(repo)
      onShowToast(
        t('mobile.a4.rules.runResult', {
          matched: summary.matched,
          logged: summary.logged,
          bookmarks: summary.bookmarksCreated,
          offline: summary.offlineCached,
        }),
      )
      await reload()
      if (onReloadSnapshot) await onReloadSnapshot()
    } finally {
      setRunning(false)
    }
  }

  const toggleCategory = (category: string) => {
    setForm((prev) => ({
      ...prev,
      categories: prev.categories.includes(category)
        ? prev.categories.filter((c) => c !== category)
        : [...prev.categories, category],
    }))
  }

  return (
    <section className="space-y-4" data-testid="mobile-rules-view" aria-label={t('mobile.a4.rules.title')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-[var(--ink)]">{t('mobile.a4.rules.title')}</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">
            {t('mobile.a4.rules.desc')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={running || busy}
            onClick={() => void handleRunNow()}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
            data-testid="rule-run-now"
          >
            <Play className="h-3.5 w-3.5" />
            <span>{running ? t('mobile.a4.rules.running') : t('mobile.a4.rules.runNow')}</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)]"
            data-testid="rule-new"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('mobile.a4.rules.new')}</span>
          </button>
        </div>
      </div>

      {renderTemplates({ t, templates, busy, handleCreateFromTemplate })}

      {formOpen ? (
        <div className="gn-mobile-card space-y-3 p-4" data-testid="rule-form">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              {form.id ? t('mobile.a4.rules.edit') : t('mobile.a4.rules.new')}
            </h3>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] text-[var(--muted)]"
              aria-label={t('mobile.a3.common.close')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.name')}</span>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={t('mobile.a4.rules.namePlaceholder')}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
              data-testid="rule-name"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.matchMode')}</span>
            <div className="grid grid-cols-2 gap-2">
              {(['all', 'any'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setForm({ ...form, matchMode: mode })}
                  aria-pressed={form.matchMode === mode}
                  className={cn(
                    'gn-mobile-touch rounded-lg border px-3 text-xs font-medium',
                    form.matchMode === mode
                      ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                      : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                  )}
                  data-testid={`rule-match-${mode}`}
                >
                  {mode === 'all' ? t('mobile.a4.rules.matchAll') : t('mobile.a4.rules.matchAny')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.keywords')}</span>
              <input
                type="text"
                value={form.keywords}
                onChange={(e) => setForm({ ...form, keywords: e.target.value })}
                placeholder={t('mobile.a4.smartChannels.keywordsPlaceholder')}
                className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
                data-testid="rule-keywords"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">
                {t('mobile.a4.rules.excludeKeywords')}
              </span>
              <input
                type="text"
                value={form.excludeKeywords}
                onChange={(e) => setForm({ ...form, excludeKeywords: e.target.value })}
                placeholder={t('mobile.a4.smartChannels.keywordsPlaceholder')}
                className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
                data-testid="rule-exclude-keywords"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.categories')}</span>
            <div className="flex flex-wrap gap-1.5">
              {CATEGORY_OPTIONS.map((cat) => {
                const active = form.categories.includes(cat.id)
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => toggleCategory(cat.id)}
                    aria-pressed={active}
                    className={cn(
                      'gn-mobile-touch rounded-full border px-3 text-xs font-medium',
                      active
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                        : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                    )}
                    data-testid={`rule-category-${cat.id}`}
                  >
                    {t(cat.labelKey)}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.platforms')}</span>
              <input
                type="text"
                value={form.platforms}
                onChange={(e) => setForm({ ...form, platforms: e.target.value })}
                placeholder={t('mobile.a4.rules.platformsPlaceholder')}
                className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)] placeholder:text-[var(--muted)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.minHeat')}</span>
              <input
                type="number"
                min={0}
                max={100}
                value={form.minHeat}
                onChange={(e) => setForm({ ...form, minHeat: e.target.value })}
                className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
                data-testid="rule-min-heat"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.minPlatforms')}</span>
            <input
              type="number"
              min={0}
              max={20}
              value={form.minPlatforms}
              onChange={(e) => setForm({ ...form, minPlatforms: e.target.value })}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
              data-testid="rule-min-platforms"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.actions')}</span>
            <div className="grid grid-cols-2 gap-2">
              {ACTION_TOGGLES.map((action) => {
                const Icon = action.icon
                const active = form[action.id]
                return (
                  <button
                    key={action.id}
                    type="button"
                    role="switch"
                    aria-checked={active}
                    onClick={() => setForm({ ...form, [action.id]: !active })}
                    className={cn(
                      'gn-mobile-touch inline-flex items-center gap-1.5 rounded-lg border px-3 text-left text-xs font-medium',
                      active
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                        : 'border-[var(--rule)] bg-[var(--canvas)] text-[var(--ink)]',
                    )}
                    data-testid={`rule-action-${action.id}`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t(action.labelKey)}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2 border-t border-[var(--rule)] pt-3">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)]">
              <Clock className="h-3.5 w-3.5" />
              <span>{t('mobile.a4.rules.quietHours')}</span>
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.quietStart')}</span>
                <input
                  type="time"
                  value={form.quietHoursStart}
                  onChange={(e) => setForm({ ...form, quietHoursStart: e.target.value })}
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-2 text-sm text-[var(--ink)]"
                  data-testid="rule-quiet-start"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.quietEnd')}</span>
                <input
                  type="time"
                  value={form.quietHoursEnd}
                  onChange={(e) => setForm({ ...form, quietHoursEnd: e.target.value })}
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-2 text-sm text-[var(--ink)]"
                  data-testid="rule-quiet-end"
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.cooldown')}</span>
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={form.cooldownMinutes}
                  onChange={(e) => setForm({ ...form, cooldownMinutes: e.target.value })}
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
                  data-testid="rule-cooldown"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.dailyLimit')}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={form.dailyLimit}
                  onChange={(e) => setForm({ ...form, dailyLimit: e.target.value })}
                  className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
                  data-testid="rule-daily-limit"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] pt-3">
            <span className="text-xs font-medium text-[var(--ink)]">{t('mobile.a4.rules.enabled')}</span>
            <button
              type="button"
              role="switch"
              aria-checked={form.enabled}
              onClick={() => setForm({ ...form, enabled: !form.enabled })}
              className={cn(
                'gn-mobile-touch rounded-full border px-3.5 text-xs font-medium',
                form.enabled
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
              )}
              data-testid="rule-enabled"
            >
              {form.enabled ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setFormOpen(false)}
              className="gn-mobile-touch rounded-lg border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
            >
              {t('mobile.a3.common.cancel')}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave()}
              className="gn-mobile-touch rounded-lg border border-[var(--ink)] bg-[var(--ink)] px-3 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
              data-testid="rule-save"
            >
              {t('mobile.a3.common.save')}
            </button>
          </div>
        </div>
      ) : null}

      {renderRules({ t, rules, busy, handleToggleRule, openEdit, setPendingDelete })}

      {renderRuleHistory({ t, busy, reload, logs, ruleNameById })}

      <MobileConfirmSheet
        open={pendingDelete !== null}
        title={t('mobile.a4.rules.deleteTitle')}
        message={t('mobile.a4.rules.deleteConfirm')}
        danger
        busy={busy}
        t={t}
        onConfirm={() => void handleDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </section>
  )
}

function renderTemplates({
  t,
  templates,
  busy,
  handleCreateFromTemplate,
}: {
  t: MobileTranslateFn
  templates: AutomationRuleTemplate[]
  busy: boolean
  handleCreateFromTemplate: (templateId: string) => Promise<void>
}) {
  return (
    <section className="space-y-2" aria-label={t('mobile.a4.rules.templates')}>
      <div>
        <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--ink)]">
          <FilePlus2 className="h-4 w-4" />
          <span>{t('mobile.a4.rules.templates')}</span>
        </h3>
        <p className="text-xs text-[var(--muted)]">{t('mobile.a4.rules.templatesDesc')}</p>
      </div>
      <div className="space-y-2">
        {templates.map((template) => {
          const keys = TEMPLATE_KEYS[template.id]
          const name = keys ? t(keys.name) : template.name
          const desc = keys ? t(keys.desc) : template.description
          return (
            <article
              key={template.id}
              className="gn-mobile-card flex items-center justify-between gap-3 p-3"
              data-testid="rule-template-card"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--ink)]">{name}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted)]">{desc}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCreateFromTemplate(template.id)}
                className="gn-mobile-touch shrink-0 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium text-[var(--ink)] disabled:opacity-50"
                data-testid={`rule-template-create-${template.id}`}
              >
                {t('mobile.a4.rules.createFromTemplate')}
              </button>
            </article>
          )
        })}
      </div>
    </section>
  )
}

function renderRuleHistory({
  t,
  busy,
  reload,
  logs,
  ruleNameById,
}: {
  t: MobileTranslateFn
  busy: boolean
  reload: () => Promise<void>
  logs: MobileAutomationRuleMatchLogView[]
  ruleNameById: Map<string, string>
}) {
  return (
    <section className="space-y-2" aria-label={t('mobile.a4.rules.logs')}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--ink)]">{t('mobile.a4.rules.logs')}</h3>
        <button
          type="button"
          disabled={busy}
          onClick={() => void reload()}
          className="gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule)] px-3 text-xs text-[var(--muted)] disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>{t('mobile.a4.rules.logs')}</span>
        </button>
      </div>
      {logs.length === 0 ? (
        <div className="gn-mobile-card p-4 text-center text-xs text-[var(--muted)]">
          {t('mobile.a4.rules.logsEmpty')}
        </div>
      ) : (
        <ul className="gn-mobile-card divide-y divide-[var(--rule)]" data-testid="rule-log-list">
          {logs.map((log) => (
            <li key={log.id} className="space-y-1 px-3.5 py-2.5 text-xs" data-testid="rule-log-item">
              <p className="font-medium text-[var(--ink)]">
                {t('mobile.a4.rules.logLine', {
                  time: formatShortClock(log.matchedAt),
                  rule: ruleNameById.get(log.ruleId) ?? log.ruleId,
                  key: log.entityKey,
                })}
              </p>
              {log.actions.length > 0 ? (
                <p className="text-[var(--muted)]">
                  {t('mobile.a4.rules.logActions', { actions: log.actions.join(', ') })}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function renderRules({
  t,
  rules,
  busy,
  handleToggleRule,
  openEdit,
  setPendingDelete,
}: {
  t: MobileTranslateFn
  rules: MobileAutomationRule[]
  busy: boolean
  handleToggleRule: (rule: MobileAutomationRule) => Promise<void>
  openEdit: (rule: MobileAutomationRule) => void
  setPendingDelete: React.Dispatch<React.SetStateAction<MobileAutomationRule | null>>
}) {
  return (
    <section className="space-y-2" aria-label={t('mobile.a4.rules.list')}>
      <h3 className="text-sm font-semibold text-[var(--ink)]">{t('mobile.a4.rules.list')}</h3>
      {rules.length === 0 ? (
        <div className="gn-mobile-card p-6 text-center text-sm text-[var(--muted)]">
          {t('mobile.a4.rules.empty')}
        </div>
      ) : (
        <div className="space-y-2.5" data-testid="rule-list">
          {rules.map((rule) => (
            <article
              key={rule.id}
              className={cn('gn-mobile-card space-y-2 p-3.5', !rule.enabled && 'opacity-70')}
              data-testid="rule-card"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h4 className="truncate text-sm font-semibold text-[var(--ink)]">{rule.name}</h4>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                    {t('mobile.a4.rules.condSummary', { summary: conditionParts(rule, t).join(' · ') })}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">
                    {t('mobile.a4.rules.actionSummary', {
                      summary: actionLabels(rule, t).join(' · ') || '—',
                    })}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    {t('mobile.a4.rules.quietHours')} {rule.quietHoursStart}–{rule.quietHoursEnd}
                    {rule.dailyLimit > 0 ? ` · ${rule.dailyLimit}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleRule(rule)}
                    role="switch"
                    aria-checked={rule.enabled}
                    className={cn(
                      'gn-mobile-touch rounded-full border px-3 text-xs font-medium disabled:opacity-50',
                      rule.enabled
                        ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                        : 'border-[var(--rule-strong)] bg-[var(--canvas)] text-[var(--ink)]',
                    )}
                    data-testid="rule-card-toggle"
                  >
                    {rule.enabled ? t('mobile.a3.common.on') : t('mobile.a3.common.off')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openEdit(rule)}
                    className="gn-mobile-touch inline-flex items-center justify-center rounded-full text-[var(--muted)] disabled:opacity-40"
                    aria-label={t('mobile.a4.rules.edit')}
                    data-testid="rule-card-edit"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPendingDelete(rule)}
                    className="gn-mobile-touch inline-flex items-center justify-center rounded-full text-[var(--muted)] disabled:opacity-40"
                    aria-label={t('mobile.a4.rules.deleteTitle')}
                    data-testid="rule-card-delete"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
