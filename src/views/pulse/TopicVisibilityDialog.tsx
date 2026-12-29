import { StateLine } from '@/components/common/PaneState'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { TopicCluster } from '@/contracts/glassnews'
import type { TopicTracking } from '@/contracts/workspace'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import {
  dropRestoredTopic, explainBlocked, explainVisible, restoreBlockedTopic,
  type BlockReason, type BoostReason, type TopicVisibility,
} from '@/lib/topic-visibility'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import type { DesktopSettingsV1 } from '@/settings/schema'
import { updateSettings } from '@/settings/store'
import type { PulseSortMode } from './LiveWireRail'

const PAGE_SIZE = 20
type Translate = ReturnType<typeof useI18n>['t']
/** 规则所在的设置位置。 */
export type RuleSettingsTarget = 'interests' | 'personal-curation' | 'source-keywords' | 'automation-rules'

const GROUPS: readonly { kind: BlockReason['kind']; title: I18nKey; target?: RuleSettingsTarget }[] = [
  { kind: 'hidden', title: 'r35.blocked.hidden', target: 'personal-curation' },
  { kind: 'sources', title: 'r35.blocked.sources', target: 'personal-curation' },
  { kind: 'keywords', title: 'r35.blocked.keywords', target: 'source-keywords' },
  { kind: 'rules', title: 'r35.blocked.rules', target: 'automation-rules' },
  { kind: 'category', title: 'r35.blocked.category', target: 'personal-curation' },
  { kind: 'unverified', title: 'r35.blocked.unverified' },
]

function PaperDialog({ title, onClose, children, testId }: { title: string; onClose: () => void; children: ReactNode; testId: string }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDialogElement>(null)
  useDialogFocus(ref, onClose)
  return createPortal(
    <dialog ref={ref} open aria-modal="true" aria-label={title} data-testid={testId} className="gn-paper-dialog">
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div className="gn-paper-dialog-sheet">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--rule)] px-6 py-4">
          <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{title}</h2>
          <EditorialButton variant="ghost" iconOnly aria-label={t('common.close')} icon={<X size={16} />} onClick={onClose} />
        </header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">{children}</div>
      </div>
    </dialog>, document.body)
}

const quoted = (words: readonly string[]) => words.map((word) => `「${word}」`).join('')
const names = (items: readonly { label: string }[]) => items.map(({ label }) => label).join('、')

function categoryLabel(category: string, settings: DesktopSettingsV1, t: Translate): string {
  return settings.navigation.customTopics.find(({ id }) => `custom:${id}` === category)?.label
    ?? (Object.hasOwn(CATEGORY_LABELS, category) ? CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS] : t('r30.curationRules.categoryFallback'))
}

function blockText(reason: BlockReason, settings: DesktopSettingsV1, t: Translate): string {
  switch (reason.kind) {
    case 'hidden': return t('r35.reason.hidden')
    case 'sources': return t('r35.reason.sources', { names: names(reason.sources) })
    case 'keywords': return t('r35.reason.keywords', { words: quoted(reason.words) })
    case 'rules': return t('r35.reason.rules', { words: quoted(reason.rules.map(({ name }) => name)) })
    case 'category': return t('r35.reason.category', { category: categoryLabel(reason.category, settings, t) })
    case 'unverified': return t('r35.reason.unverified')
  }
}

function boostText(reason: BoostReason, t: Translate): string {
  switch (reason.kind) {
    case 'pinned': return t('r35.why.pinned')
    case 'restored': return t('r35.why.restored')
    case 'keywords': return t('r35.why.keywords', { words: quoted(reason.words) })
    case 'rules': return t('r35.why.rules', { words: quoted(reason.rules.map(({ name }) => name)) })
    case 'interest': {
      const more = quoted(reason.more.map(({ label, value }) => label ?? value))
      const less = quoted(reason.less.map(({ label, value }) => label ?? value))
      if (reason.tier === 'offset') return t('r35.why.interestOffset', { more, less })
      return reason.tier === 'more' ? t('r35.why.interestMore', { words: more }) : t('r35.why.interestLess', { words: less })
    }
    case 'hotboard': return reason.prefer ? t('r41.depthWhy') : t('r41.noise')
    case 'demoted': return t('r35.why.demoted', { names: names(reason.sources) })
    case 'partial': return t('r35.why.partial', { hidden: reason.hidden, total: reason.total, names: names(reason.sources) })
  }
}

type Entry = { cluster: TopicCluster; reasons: BlockReason[] }

function blockedEntries({ rules, blocked, excluded, unverified, category }: TopicVisibility): Entry[] {
  return [
    ...blocked.map((cluster) => ({ cluster, reasons: explainBlocked(cluster, rules) })),
    ...excluded.map((cluster) => ({ cluster, reasons: explainBlocked(cluster, rules, { category }) })),
    ...unverified.map((cluster) => ({ cluster, reasons: explainBlocked(cluster, rules, { unverified: true }) })),
  ]
}

/** 打开屏蔽清单，或解释某一条话题。 */
export type VisibilityRequest = 'blocked' | { topicId: string }

export function TopicVisibilityDialogs({ request, visibility, trackings, sortMode, ...shared }: {
  request: VisibilityRequest | null
  visibility?: TopicVisibility
  settings: DesktopSettingsV1
  trackings: Record<string, TopicTracking>
  sortMode: PulseSortMode
  onClose: () => void
  onOpenRules?: (target: RuleSettingsTarget) => void
}) {
  if (!request || !visibility) return null
  if (request === 'blocked') return <BlockedTopicsDialog visibility={visibility} {...shared} />
  return <TopicWhyDialog topicId={request.topicId} visibility={visibility} pinned={trackings[request.topicId]?.pinned === true} sortMode={sortMode} {...shared} />
}

/** 已加载话题里被挡掉的全部条目，按第一条原因分组，每条只出现一次。 */
function BlockedTopicsDialog({ visibility, settings, onClose, onOpenRules }: {
  visibility: TopicVisibility
  settings: DesktopSettingsV1
  onClose: () => void
  onOpenRules?: (target: RuleSettingsTarget) => void
}) {
  const { t } = useI18n()
  const entries = useMemo(() => blockedEntries(visibility), [visibility])
  return (
    <PaperDialog title={t('r35.blocked.title', { count: entries.length })} onClose={onClose} testId="blocked-topics-dialog">
      <p className="gn-caption text-[var(--ink-muted)]">{t('r35.blocked.scope', { count: visibility.scoped.length })}</p>
      {entries.length === 0 && <StateLine kind="empty" title={t('r35.blocked.empty')} />}
      {GROUPS.map(({ kind, title, target }) => {
        const rows = entries.filter(({ reasons }) => reasons[0]?.kind === kind)
        return rows.length > 0 && <BlockedGroup key={kind} kind={kind} title={t(title)} rows={rows} settings={settings}
          onOpenRules={target && onOpenRules ? () => { onClose(); onOpenRules(target) } : undefined} />
      })}
    </PaperDialog>
  )
}

function BlockedGroup({ kind, title, rows, settings, onOpenRules }: {
  kind: string; title: string; rows: Entry[]; settings: DesktopSettingsV1; onOpenRules?: () => void
}) {
  const { t } = useI18n()
  const [limit, setLimit] = useState(PAGE_SIZE)
  const heading = useRef<HTMLHeadingElement>(null)
  const restore = ({ cluster, reasons }: Entry) => {
    updateSettings((prev) => restoreBlockedTopic(prev, cluster.id, reasons))
    heading.current?.focus({ preventScroll: true })
  }
  return (
    <section data-blocked-kind={kind} aria-label={title}>
      <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-1">
        <h3 ref={heading} tabIndex={-1} className="gn-caption font-semibold text-[var(--ink)]">{title} · {rows.length}</h3>
        {onOpenRules && <EditorialButton variant="ghost" onClick={onOpenRules}>{t('r35.blocked.editRules')}</EditorialButton>}
      </div>
      <ul className="divide-y divide-[var(--rule)]">
        {rows.slice(0, limit).map((entry) => (
          <li key={entry.cluster.id} data-blocked-topic={entry.cluster.id} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <p className="gn-ui text-[var(--ink)] [overflow-wrap:anywhere]">{entry.cluster.headline}</p>
              <p className="gn-meta mt-0.5 text-[var(--ink-muted)]">{entry.reasons.map((reason) => blockText(reason, settings, t)).join(' · ')}</p>
            </div>
            <EditorialButton variant="ghost" className="shrink-0" aria-label={t('r35.blocked.restoreNamed', { title: entry.cluster.headline })}
              onClick={() => restore(entry)}>{t('r35.blocked.restore')}</EditorialButton>
          </li>
        ))}
      </ul>
      {rows.length > limit && <EditorialButton variant="ghost" onClick={() => setLimit((count) => count + PAGE_SIZE)}>{t('r30.curationRules.more')}</EditorialButton>}
    </section>
  )
}

const SORT_LABELS: Record<PulseSortMode, I18nKey> = { heat: 'r35.why.sortHeat', latest: 'r35.why.sortLatest', gap: 'r35.why.sortGap' }

/** 当前可见话题受哪些规则影响，以及本来的排序依据。 */
function TopicWhyDialog({ topicId, visibility, settings, pinned, sortMode, onClose, onOpenRules }: {
  topicId: string
  visibility: TopicVisibility
  settings: DesktopSettingsV1
  pinned: boolean
  sortMode: PulseSortMode
  onClose: () => void
  onOpenRules?: (target: RuleSettingsTarget) => void
}) {
  const { t } = useI18n()
  const cluster = visibility.scoped.find(({ id }) => id === topicId)
  if (!cluster) return null
  const reasons = explainVisible(cluster, visibility.rules, {
    pinned, preferEditorial: settings.reading.preferEditorialOverHotboard, demotedSources: settings.sources.demotedSources,
    interests: settings.reading.interestsPaused ? undefined : settings.reading.interests,
  })
  const platforms = new Set(cluster.sources.map(({ platform }) => platform)).size
  return (
    <PaperDialog title={t('r35.why.title')} onClose={onClose} testId="topic-why-dialog">
      <p className="font-editorial gn-lead text-[var(--ink)]">{cluster.headline}</p>
      <section aria-label={t('r35.why.rulesTitle')}>
        <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r35.why.rulesTitle')}</h3>
        {reasons.length === 0 ? <p className="gn-ui mt-1 text-[var(--ink-muted)]">{t('r35.why.none')}</p> : (
          <ul className="mt-1 divide-y divide-[var(--rule)]">
            {reasons.map((reason) => (
              <li key={reason.kind} data-why-kind={reason.kind} className="gn-ui flex items-center justify-between gap-3 py-1.5 text-[var(--ink)]">
                <span className="min-w-0 [overflow-wrap:anywhere]">{boostText(reason, t)}</span>
                {reason.kind === 'restored' && <EditorialButton variant="ghost" className="shrink-0"
                  onClick={() => { updateSettings((prev) => dropRestoredTopic(prev, topicId)); onClose() }}>{t('r35.why.undoRestore')}</EditorialButton>}
                {reason.kind === 'interest' && onOpenRules && <EditorialButton variant="ghost" className="shrink-0"
                  onClick={() => { onClose(); onOpenRules('interests') }}>{t('r35.interest.manage')}</EditorialButton>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label={t('r35.why.factsTitle')}>
        <h3 className="gn-caption font-semibold text-[var(--ink)]">{t('r35.why.factsTitle')}</h3>
        <p className="gn-ui mt-1 text-[var(--ink-muted)]">
          {[t(SORT_LABELS[sortMode]), t('r35.why.sources', { sources: cluster.sources.length, platforms }), t('r35.why.heat', { heat: Math.round(cluster.heatIndex) })].join(' · ')}
        </p>
      </section>
    </PaperDialog>
  )
}
