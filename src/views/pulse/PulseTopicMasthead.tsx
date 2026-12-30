import { CoverageBlindspotStrip } from '@/components/pulse/CoverageBlindspotStrip'
import { AI_TAG_LABELS } from '@/lib/ai-circle'
import { BilingualText } from '@/components/common/BilingualText'
import { Eye, Newspaper } from 'lucide-react'
import { MenuItem, MoreActions } from '@/components/common/MoreActions'
import { quotedLead } from './topic-summary'
import { EditorialButton } from '@/components/common/EditorialButton'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { displaySourceName, formatRelativeTimeZh } from '@/lib/format'
import { resolveClusterAiTags } from '@/lib/workspace-filters'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { PulseWorkspaceModel } from './pulse-workspace-model'

interface PulseTopicProps {
  model: PulseWorkspaceModel
  leadCluster: TopicCluster
}

export function PulseTrackingActions({ model, leadCluster }: PulseTopicProps) {
  const { trackings, onTogglePin, onSaveSnapshot, onSetTrackingStatus, onOpenChangeLog, t } = model
  const tracking = trackings[leadCluster.id]
  const leadStatus = tracking?.status ?? 'untracked'
  const leadPinned = Boolean(tracking?.pinned)
  return (
    <>
      <MenuItem onClick={() => onTogglePin(leadCluster.id)}>{leadPinned ? t('pulse.unemphasis') : t('pulse.setAsFocus')}</MenuItem>
      <MenuItem onClick={() => onSaveSnapshot(leadCluster.id)}>{t('pulse.saveSnapshot')}</MenuItem>
      {leadStatus === 'paused' || leadStatus === 'closed' || leadStatus === 'resolved' ? (
        <MenuItem onClick={() => onSetTrackingStatus(leadCluster.id, 'watching')}>{t('pulse.restoreAttention')}</MenuItem>
      ) : [1, 3, 7].map((days) => (
        <MenuItem key={days} onClick={() => onSetTrackingStatus(leadCluster.id, 'paused', { pauseDays: days })}>{t('pulse.pause')}{' '}{days}{' '}{t('aiDesk.sky')}</MenuItem>
      ))}
      {leadStatus !== 'resolved' && <MenuItem onClick={() => onSetTrackingStatus(leadCluster.id, 'resolved')}>{t('pulse.flagProcessed')}</MenuItem>}
      {leadStatus !== 'closed' && <MenuItem onClick={() => onSetTrackingStatus(leadCluster.id, 'closed')}>{t('pulse.turnOffHotspot')}</MenuItem>}
      <MenuItem onClick={() => onOpenChangeLog(leadCluster.id)}>{t('pulse.viewChangeHistory')}</MenuItem>
    </>
  )
}

export function PulseTopicMasthead({ model, leadCluster, readSource, distinctSummary }: PulseTopicProps & {
  readSource: (source: SourceItem) => void
  distinctSummary: string | null | undefined
}) {
  const { settings, onOpenBriefing, unreadAlertCount, trackings, onSetTrackingStatus, t } = model
  const watching = trackings[leadCluster.id]?.status === 'watching'
  const toggleWatch = () => onSetTrackingStatus(leadCluster.id, watching ? 'untracked' : 'watching')
  const category = getClusterCategoryTheme(leadCluster)
  const quote = !distinctSummary && quotedLead(leadCluster.headline, leadCluster.sources)
  return (
    <header className="gn-feature gn-topic-masthead">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <div className="gn-meta text-[var(--ink-muted)] tabular-nums">
          <strong data-cat={category.id} className="text-[var(--gn-k)]">{category.label}</strong> · {t('pulse.reportCount', { count: leadCluster.sources.length })} · {t('r42.updatedAgo', { time: formatRelativeTimeZh(leadCluster.updatedAt) })}{resolveClusterAiTags(leadCluster).slice(0, 2).map((tag) => ' · ' + AI_TAG_LABELS[tag])}
        </div>
        <CoverageBlindspotStrip key={leadCluster.id} topicId={leadCluster.id} variant="badge" />
      </div>
      <h1 className="font-editorial gn-headline mt-2 text-balance font-semibold tracking-[-0.025em] text-[var(--ink)]">
        <BilingualText inline text={leadCluster.headline} unitId={leadCluster.id + ':headline'} fieldKind="title" settings={settings} />
      </h1>
      {distinctSummary && <p className="gn-ui mt-3 leading-relaxed text-[var(--ink-muted)]">
        <BilingualText inline text={distinctSummary} unitId={leadCluster.id + ':neutralSummary'} fieldKind="excerpt" settings={settings} />
      </p>}
      {quote && (
        <blockquote className="gn-ui mt-3 leading-relaxed text-[var(--ink-muted)]" data-quoted-source={quote.id}>
          {quote.excerpt}{' '}
          <EditorialButton variant="link" className="gn-meta" onClick={() => readSource(quote)}>
            {t('pulse.quotedFrom', { source: displaySourceName(quote) })}
          </EditorialButton>
        </blockquote>
      )}
      <div className="gn-pill-actions mt-3 flex flex-wrap items-center gap-2">
        <EditorialButton variant="primary" icon={<Eye size={14} />}
          aria-pressed={watching} onClick={toggleWatch}>
          {watching ? t('pulse.following') : t('pulse.focusOn2')}
        </EditorialButton>
        <AddToDossierButton
          itemKind="topic"
          entityId={leadCluster.id}
          title={leadCluster.headline}
          excerpt={leadCluster.neutralSummary}
        />
        {onOpenBriefing && (
          <EditorialButton
            variant="ghost"
            size="sm"
            icon={<Newspaper size={14} />}
            onClick={onOpenBriefing}
          >{t('modals.todaySQuickFacts2')}{unreadAlertCount > 0 ? ` (${unreadAlertCount})` : ''}
          </EditorialButton>
        )}
        <MoreActions label={t('pulse.moreHotSpots')}><PulseTrackingActions model={model} leadCluster={leadCluster} /></MoreActions>
      </div>
    </header>
  )
}
