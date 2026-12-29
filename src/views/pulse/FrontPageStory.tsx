import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { useI18n } from '@/i18n/useI18n'
import { getProgressBridge } from '@/platform/progress-bridge'
import { frontPageDeck } from './front-page-deck'
import type { FrontPageEntry, ReportDifference } from '@/contracts/front-page'
import type { TopicCluster } from '@/contracts/glassnews'
import { PLATFORM_META } from '@/lib/format'
import { acknowledgeWithUndo } from '@/lib/progress-acknowledge'

function differenceKindKey(kind: ReportDifference['kind']): 'pulse.r17.diffNumber' | 'pulse.r17.diffDate' | 'pulse.r17.diffStatus' {
  return kind === 'number' ? 'pulse.r17.diffNumber' : kind === 'date' ? 'pulse.r17.diffDate' : 'pulse.r17.diffStatus'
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
  const deck = lead ? frontPageDeck(entry.headline, topic?.neutralSummary) : null
  const platforms = [...new Set(topic?.sources.map(source => source.platform))].slice(0, 3)
  const reasonLabel = (entry: FrontPageEntry) => entry.reasons.slice(0, 2).map((reason) => {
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
  }).join(' · ')

  return (
    <li className="gn-front-story" data-front-page-lead={lead || undefined}>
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
      <p className="gn-meta mt-auto pt-2 text-[var(--ink-muted)]">
        <span className="mr-2 font-semibold text-[var(--accent)] tabular-nums">{String(index + 1).padStart(2, '0')}</span>
        {platforms.map(platform => (
          <span key={platform} aria-hidden className="mr-1 inline-block size-1.5 rounded-full align-middle"
            style={{ backgroundColor: PLATFORM_META[platform].dotVar }} />
        ))}{' '}
        {reasonLabel(entry)}{' · '}{dateLabel(entry.latestObservedAt)}
      </p>
      <div className="gn-front-actions">
        <AddToDossierButton itemKind="topic" entityId={entry.topicId} title={entry.headline} compact />
        <EditorialButton size="sm" variant="ghost" disabled={!progress}
          onClick={() => { if (progress) acknowledgeWithUndo(progress, [entry]) }}>{t('pulse.r17.ack')}</EditorialButton>
      </div>
      {entry.kind === 'change' && (
        <EditorialButton className="self-start" size="sm" variant="ghost" onClick={() => openEntry(entry)}>{t('pulse.r17.open')}</EditorialButton>
      )}
    </li>
  )
}
