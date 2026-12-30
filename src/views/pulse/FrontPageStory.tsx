import { formatDateAs } from '@/lib/date-formatters'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { SourceMark } from '@/components/common/SourceMark'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { useI18n } from '@/i18n/useI18n'
import { getProgressBridge } from '@/platform/progress-bridge'
import { frontPageDeck } from './front-page-deck'
import type { FrontPageEntry, ReportDifference } from '@/contracts/front-page'
import type { TopicCluster } from '@/contracts/glassnews'
import { acknowledgeWithUndo } from '@/lib/progress-acknowledge'

function differenceKindKey(kind: ReportDifference['kind']): 'pulse.r17.diffNumber' | 'pulse.r17.diffDate' | 'pulse.r17.diffStatus' {
  return kind === 'number' ? 'pulse.r17.diffNumber' : kind === 'date' ? 'pulse.r17.diffDate' : 'pulse.r17.diffStatus'
}

function reasonLabel(reason: FrontPageEntry['reasons'][number], t: ReturnType<typeof useI18n>['t']) {
  switch (reason.kind) {
    case 'platforms': return t('pulse.r17.reasonPlatforms', { count: reason.count ?? 0 })
    case 'topRank': return t('pulse.r17.reasonTopRank', { rank: reason.rank ?? 0 })
    case 'rankRise': return t('pulse.r17.reasonRankRise', { delta: reason.delta ?? 0 })
    case 'newEvent': return t('pulse.r17.reasonNewEvent')
    case 'numberChange': return t('pulse.r17.reasonNumberChange')
    case 'dateChange': return t('pulse.r17.reasonDateChange')
    case 'statusChange': return t('pulse.r17.reasonStatusChange')
    default: return t('pulse.r17.reasonUpdated')
  }
}

function FrontPageMeta({ entry, index, topic, dateLabel }: {
  entry: FrontPageEntry
  index: number
  topic?: TopicCluster
  dateLabel: (value: string) => string
}) {
  const { t, locale } = useI18n()
  const platforms = [...new Set(topic?.sources.map(source => source.platform))].slice(0, 3)
  const full = dateLabel(entry.latestObservedAt)
  const today = new Date(entry.latestObservedAt).toDateString() === new Date().toDateString()
  return (
    <p className="gn-front-meta gn-meta mt-auto pt-2 text-[var(--ink-muted)]">
      <span className="shrink-0 font-semibold text-[var(--accent)] tabular-nums">{String(index + 1).padStart(2, '0')}</span>
      {platforms.length > 0 && <span className="flex shrink-0 gap-1">{platforms.map(platform => (
        <SourceMark key={platform} platform={platform} label={topic?.sources.find(s => s.platform === platform)?.sourceLabel} />
      ))}</span>}
      <span className="flex min-w-0 items-center gap-2">
        <span className="min-w-0">{entry.reasons.slice(0, 2).map(reason => reasonLabel(reason, t)).join(' · ')}</span>
        {/* Today's stories need the hour only; the full date stays in the tooltip. */}
        <time dateTime={entry.latestObservedAt} title={full} className="shrink-0 whitespace-nowrap tabular-nums">
          {today ? formatDateAs('clock', locale, entry.latestObservedAt) : full}
        </time>
      </span>
    </p>
  )
}

export function FrontPageStory({ entry, index, topic, dateLabel, openEntry }: {
  entry: FrontPageEntry
  index: number
  topic?: TopicCluster
  dateLabel: (value: string) => string
  openEntry: (entry: FrontPageEntry) => void
}) {
  const { t } = useI18n()
  const progress = getProgressBridge()
  const lead = entry.kind === 'headline' && index === 0
  const category = topic && getClusterCategoryTheme(topic)
  const deck = lead ? frontPageDeck(entry.headline, topic?.neutralSummary) : null

  return (
    <li className={lead ? 'gn-front-story gn-front-lead gn-feature' : 'gn-front-story'} data-front-page-lead={lead || undefined}>
      {category && <span className="gn-meta mb-1 font-semibold text-[var(--gn-k)]" data-cat={category.id}>{category.label}</span>}
      <EditorialButton type="button" onClick={() => openEntry(entry)}
        variant="link" className={'font-editorial block w-full break-words text-start text-[var(--ink)] hover:underline ' +
        (lead ? 'gn-headline font-semibold' : 'gn-lead font-medium')}>
        {entry.headline}
      </EditorialButton>
      {deck && <p data-front-page-deck="" className="gn-lead mt-2 line-clamp-3 break-words text-[var(--ink-muted)]">{deck}</p>}
      {entry.kind === 'change' && entry.difference && (
        <p className="gn-meta mt-1 break-words text-[var(--ink)]">
          {t(differenceKindKey(entry.difference.kind))}{' · '}
          {t('pulse.r17.changeLine', { before: entry.difference.before.value, after: entry.difference.after.value })}
        </p>
      )}
      <FrontPageMeta entry={entry} index={index} topic={topic} dateLabel={dateLabel} />
      <div className={lead ? 'gn-front-actions gn-pill-actions' : 'gn-front-actions'}>
        {lead && <EditorialButton variant="primary" onClick={() => openEntry(entry)}>{t('r40.read')}</EditorialButton>}
        <AddToDossierButton itemKind="topic" entityId={entry.topicId} title={entry.headline} compact={!lead} />
        <EditorialButton size="sm" variant={lead ? 'secondary' : 'ghost'} disabled={!progress}
          onClick={() => { if (progress) acknowledgeWithUndo(progress, [entry]) }}>{t('pulse.r17.ack')}</EditorialButton>
      </div>
      {entry.kind === 'change' && (
        <EditorialButton className="self-start" size="sm" variant="ghost" onClick={() => openEntry(entry)}>{t('pulse.r17.open')}</EditorialButton>
      )}
    </li>
  )
}
