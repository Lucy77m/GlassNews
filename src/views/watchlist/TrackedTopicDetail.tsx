import { useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { BookOpen, CheckCheck, ExternalLink, Eye, Scale } from 'lucide-react'
import { BilingualText } from '@/components/common/BilingualText'
import { EditorialButton } from '@/components/common/EditorialButton'
import { MoreActions } from '@/components/common/MoreActions'
import { PlatformBadge } from '@/components/common/PlatformBadge'
import type { SourceItem, TopicCluster } from '@/contracts/glassnews'
import type { TopicChange, TopicTracking, TopicTrackingStatus } from '@/contracts/workspace'
import { getClusterCategoryTheme } from '@/lib/cluster-metrics'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { useI18n } from '@/i18n/useI18n'

export function TrackedTopicDetail({
  activeTopic,
  activeTopicChanges,
  distinctSummary,
  settings,
  trackings,
  unreadCountByTopic,
  onSetTrackingStatus,
  onTogglePin,
  onSaveSnapshot,
  onMarkChangeRead,
  onMarkAllTopicChangesRead,
  onOpenDebate,
  onSelectClusterInRealtime,
  onReadSource,
}: {
  activeTopic: TopicCluster
  activeTopicChanges: TopicChange[]
  distinctSummary?: string
  settings?: SettingsV1
  trackings: Record<string, TopicTracking>
  unreadCountByTopic: Record<string, number>
  onSetTrackingStatus: (
    clusterId: string,
    status: TopicTrackingStatus,
    options?: { pauseDays?: number },
  ) => void
  onTogglePin: (clusterId: string) => void
  onSaveSnapshot: (clusterId: string) => void
  onMarkChangeRead: (changeId: string) => void
  onMarkAllTopicChangesRead: (topicId: string) => void
  onOpenDebate: (clusterId: string) => void
  onSelectClusterInRealtime: (id: string) => void
  onReadSource: (source: SourceItem) => void
}) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  return (
              <div className="relative flex min-h-0 flex-1 flex-col">
              <div ref={scrollRef} className="gn-section-py gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-8 pb-10 lg:px-10">
                <div className="mx-auto max-w-[760px] space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] pb-3">
                    <div className="gn-caption flex flex-wrap items-center gap-2 text-[var(--ink-subtle)]">
                      <span className="font-semibold text-[var(--accent)]">
                        {getClusterCategoryTheme(activeTopic).label}
                      </span>
                      <span>·</span>
                      <span className="tabular-nums">{activeTopic.sources.length}{' '}{t('modals.newsSource')}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        {formatRelativeTimeZh(activeTopic.updatedAt)}{t('github.renew')}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        icon={<Eye size={13} />}
                        aria-pressed={trackings[activeTopic.id]?.status === 'watching'}
                        onClick={() =>
                          onSetTrackingStatus(
                            activeTopic.id,
                            trackings[activeTopic.id]?.status === 'watching'
                              ? 'untracked'
                              : 'watching',
                          )
                        }
                      >
                        {trackings[activeTopic.id]?.status === 'watching' ? t('pulse.following') : t('pulse.restoreAttention')}
                      </EditorialButton>
                      <MoreActions label={t('watchlist.followMoreTopics')}>
                        <button type="button" onClick={() => onTogglePin(activeTopic.id)}>
                          {trackings[activeTopic.id]?.pinned ? t('pulse.unemphasis') : t('pulse.setAsFocus')}
                        </button>
                        <button type="button" onClick={() => onSaveSnapshot(activeTopic.id)}>{t('pulse.saveSnapshot')}</button>
                        {[1, 3, 7].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() =>
                              onSetTrackingStatus(activeTopic.id, 'paused', { pauseDays: days })
                            }
                          >{t('pulse.pause')}{' '}{days}{' '}{t('aiDesk.sky')}</button>
                        ))}
                        <button
                          type="button"
                          onClick={() => onSetTrackingStatus(activeTopic.id, 'resolved')}
                        >{t('pulse.flagProcessed')}</button>
                        <button
                          type="button"
                          onClick={() => onSetTrackingStatus(activeTopic.id, 'closed')}
                        >{t('pulse.turnOffHotspot')}</button>
                      </MoreActions>
                      <EditorialButton
                        variant="secondary"
                        size="sm"
                        icon={<Scale size={13} />}
                        onClick={() => onOpenDebate(activeTopic.id)}
                      >{t('watchlist.aiResearchAndJudgment')}</EditorialButton>
                    </div>
                  </div>

                  <div>
                    <h1 className="font-editorial gn-headline font-semibold tracking-[-0.025em] text-[var(--ink)]">
                      {settings ? (
                        <BilingualText
                          inline
                          text={activeTopic.headline}
                          unitId={activeTopic.id}
                          fieldKind="title"
                          settings={settings}
                        />
                      ) : (
                        activeTopic.headline
                      )}
                    </h1>
                    {distinctSummary && (
                      <p className="gn-lead mt-2.5 text-[var(--ink-muted)]">
                        {settings ? (
                          <BilingualText
                            inline
                            text={distinctSummary}
                            unitId={activeTopic.id}
                            fieldKind="excerpt"
                            settings={settings}
                          />
                        ) : (
                          distinctSummary
                        )}
                      </p>
                    )}
                  </div>

                  <section aria-label={t('watchlist.trackChanges')} className="space-y-3">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
                      <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('watchlist.snapshotChangeTimeline')}{activeTopicChanges.length})
                      </h2>
                      {(unreadCountByTopic[activeTopic.id] ?? 0) > 0 && (
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          icon={<CheckCheck size={13} />}
                          onClick={() => onMarkAllTopicChangesRead(activeTopic.id)}
                        >{t('modals.markAllAsRead')}</EditorialButton>
                      )}
                    </div>

                    {activeTopicChanges.length === 0 ? (
                      <p className="gn-caption rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3 text-[var(--ink-subtle)]">{t('watchlist.thereIsNoSnapshotChange')}</p>
                    ) : (
                      <div className="divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)] px-4">
                        {activeTopicChanges.map((ch) => (
                          <div
                            key={ch.id}
                            className="flex items-start justify-between gap-3 py-3"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)] tabular-nums">
                                <span>{formatRelativeTimeZh(ch.createdAt)}</span>
                                {!ch.readAt && (
                                  <span className="rounded-[var(--r-xs)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-semibold text-[var(--accent)]">{t('watchlist.unread')}</span>
                                )}
                              </div>
                              <p className="gn-caption text-[var(--ink)]">{ch.summary}</p>
                            </div>
                            {!ch.readAt && (
                              <EditorialButton
                                variant="ghost"
                                size="sm"
                                onClick={() => onMarkChangeRead(ch.id)}
                              >{t('modals.markAsRead')}</EditorialButton>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  <section aria-label={t('watchlist.listOfAssociatedSources')} className="space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[var(--rule)] pb-2">
                      <h2 className="gn-caption font-semibold text-[var(--ink)]">{t('watchlist.associatedSources')}{activeTopic.sources.length})
                      </h2>
                      <button
                        type="button"
                        onClick={() => onSelectClusterInRealtime(activeTopic.id)}
                        className="gn-meta cursor-pointer font-medium text-[var(--accent)] hover:underline"
                      >{t('watchlist.viewInLiveHotspot')}</button>
                    </div>
                    <div className="divide-y divide-[var(--rule)]">
                      {activeTopic.sources.map((src) => (
                        <div
                          key={src.id}
                          className="flex items-start justify-between gap-3 py-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="gn-meta flex items-center gap-2 text-[var(--ink-subtle)]">
                              <PlatformBadge
                                platform={src.platform}
                                label={src.platform === 'rss' ? src.sourceLabel : undefined}
                                size="sm"
                              />
                              <span>{formatRelativeTimeZh(src.publishedAt)}</span>
                            </div>
                            <div className="gn-ui font-medium text-[var(--ink)]">{src.title}</div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <EditorialButton
                              variant="secondary"
                              size="sm"
                              icon={<BookOpen size={12} />}
                              onClick={() => onReadSource(src)}
                            >{t('watchlist.read')}</EditorialButton>
                            {/^https?:\/\//i.test(src.url) && (
                              <button
                                type="button"
                                aria-label={t('watchlist.openInYourBrowser', { title: src.title })}
                                onClick={() => void openExternalUrl(src.url)}
                                className="gn-icon-btn size-7"
                              >
                                <ExternalLink size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>
              <ScrollToTopButton scrollRef={scrollRef} resetKey={activeTopic.id} />
              </div>
  )
}
