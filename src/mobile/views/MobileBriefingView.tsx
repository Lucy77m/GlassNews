import { useCallback, useEffect, useRef, useState } from 'react'
import { CalendarDays, Flame, Share2, VolumeX } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { DailyBriefing } from '@/contracts/r8'
import type { ReadingStats, WeeklyReview } from '@/contracts/r21'
import {
  disableMobileDeadSources,
  generateMobileDailyBriefing,
  generateMobileWeeklyReview,
  getMobileReadingStats,
} from '@/mobile/engine'
import { shareMobileArticle } from '@/mobile/native/device-bridge'
import type { MobileRepository } from '@/mobile/storage'
import type { MobileTranslateFn } from './time-format'

type BriefingSection = 'daily' | 'weekly' | 'stats'

interface MobileBriefingViewProps {
  repo: MobileRepository | null
  t: MobileTranslateFn
  onOpenTopic: (topicId: string) => void
  onShowToast: (message: string) => void
}

function BriefingPending({ failed, retry, t }: { failed: boolean; retry: () => void; t: MobileTranslateFn }) {
  if (!failed) {
    return <p role="status" className="py-8 text-center text-sm text-[var(--muted)]">{t('common.loading')}</p>
  }
  return (
    <div className="gn-mobile-card space-y-2 p-4 text-center">
      <p role="alert" className="text-sm text-[var(--ink)]">{t('common.loadingFailedTryAgain')}</p>
      <button className="gn-mobile-touch gn-mobile-capsule" type="button" onClick={retry}>
        {t('common.retry')}
      </button>
    </div>
  )
}

/**
 * Stage A3 D4 — R21 Zero-AI daily briefing, 7-day weekly review and 7/30-day reading
 * stats with streak, category distribution, noisy-source diagnosis and one-click disable.
 */
export function MobileBriefingView({ repo, t, onOpenTopic, onShowToast }: MobileBriefingViewProps) {
  const [section, setSection] = useState<BriefingSection>('daily')
  const [daily, setDaily] = useState<DailyBriefing | null>(null)
  const [weekly, setWeekly] = useState<WeeklyReview | null>(null)
  const [stats, setStats] = useState<ReadingStats | null>(null)
  const [statsWindow, setStatsWindow] = useState<7 | 30>(7)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<BriefingSection | null>(null)
  const requestVersion = useRef(0)

  const loadSection = useCallback(async (target: BriefingSection, days: 7 | 30) => {
    const version = ++requestVersion.current
    setFailed(null)
    try {
      if (!repo) {
        setFailed(target)
        return
      }
      if (target === 'daily') {
        const result = await generateMobileDailyBriefing(repo)
        if (version === requestVersion.current) setDaily(result)
      } else if (target === 'weekly') {
        const result = await generateMobileWeeklyReview(repo)
        if (version === requestVersion.current) setWeekly(result)
      } else {
        const result = await getMobileReadingStats(repo, days)
        if (version === requestVersion.current) setStats(result)
      }
    } catch {
      if (version === requestVersion.current) setFailed(target)
    }
  }, [repo])

  useEffect(() => {
    if ((section === 'daily' && !daily) || (section === 'weekly' && !weekly) ||
        (section === 'stats' && stats?.windowDays !== statsWindow)) {
      void loadSection(section, statsWindow)
    }
    return () => { requestVersion.current += 1 }
  }, [section, daily, weekly, stats?.windowDays, statsWindow, loadSection])

  const retry = () => void loadSection(section, statsWindow)

  const disableNoisy = useCallback(async () => {
    if (!repo) return
    setBusy(true)
    try {
      const res = await disableMobileDeadSources(repo)
      onShowToast(t('mobile.a3.briefing.disabled', { count: res.disabled.length }))
    } finally {
      setBusy(false)
    }
  }, [repo, t, onShowToast])

  const shareWeekly = useCallback(async () => {
    if (!weekly) return
    const lines = [
      weekly.payload.headline,
      weekly.payload.overview,
      '',
      ...weekly.payload.topTopics.map((topic, i) => `${i + 1}. ${topic.headline} (${topic.sourceCount})`),
      '',
      t('mobile.a3.briefing.zeroAi'),
    ]
    await shareMobileArticle({ title: weekly.payload.headline, text: lines.join('\n') })
  }, [weekly, t])

  return (
    <div className="space-y-3 pb-6" data-testid="mobile-briefing">
      <div className="flex gap-1.5">
        {(
          [
            ['daily', CalendarDays],
            ['weekly', CalendarDays],
            ['stats', Flame],
          ] as const
        ).map(([id, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={cn(
              'gn-mobile-capsule flex-1 justify-center',
              section === id && 'border-[var(--ink)] font-semibold',
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {t(`mobile.a3.briefing.${id}` as const)}
          </button>
        ))}
      </div>

      <p className="text-xs text-[var(--muted)]">{t('mobile.a3.briefing.zeroAi')}</p>

      {section === 'daily' ? (
        daily ? (
          <div className="space-y-3">
            <p className="text-sm">{daily.leadSummary}</p>
            <ul className="space-y-2">
              {daily.topTopics.map((topic) => (
                <li key={topic.topicId} className="gn-mobile-card p-3">
                  <button
                    type="button"
                    onClick={() => onOpenTopic(topic.topicId)}
                    className="text-left text-sm font-medium"
                  >
                    {topic.headline}
                  </button>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {t('mobile.a3.reason.platforms', { count: topic.sourceCount })} ·{' '}
                    {topic.sourceLabels.slice(0, 3).join(' / ')}
                  </p>
                </li>
              ))}
            </ul>
            {daily.keywordHits.length > 0 ? (
              <div className="gn-mobile-card p-3">
                <p className="mb-1 text-xs font-semibold">Spotlight</p>
                <ul className="space-y-1 text-xs">
                  {daily.keywordHits.slice(0, 5).map((hit) => (
                    <li key={`${hit.keyword}-${hit.url}`} className="truncate">
                      <span className="gn-mobile-spotlight">{hit.keyword}</span> · {hit.title}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <BriefingPending failed={failed === 'daily'} retry={retry} t={t} />
        )
      ) : null}

      {section === 'weekly' ? (
        weekly ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="gn-mobile-masthead-title text-base font-semibold">{weekly.payload.headline}</h3>
              <button
                type="button"
                onClick={() => void shareWeekly()}
                className="gn-mobile-capsule gap-1.5"
              >
                <Share2 className="h-3.5 w-3.5" />
                {t('mobile.a3.briefing.share')}
              </button>
            </div>
            <p className="text-sm">{weekly.payload.overview}</p>
            <ul className="space-y-1.5">
              {weekly.payload.topTopics.map((topic, i) => (
                <li key={topic.topicId} className="text-sm">
                  {i + 1}.{' '}
                  <button type="button" onClick={() => onOpenTopic(topic.topicId)} className="underline">
                    {topic.headline}
                  </button>{' '}
                  <span className="text-xs text-[var(--muted)]">
                    ({t('mobile.a3.reason.platforms', { count: topic.sourceCount })})
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-[var(--muted)]">
              {t('mobile.a3.briefing.streak', { days: weekly.payload.reading.streakDays })} ·{' '}
              {t('mobile.a3.briefing.read7d', { count: weekly.payload.reading.readLast7d })}
            </p>
          </div>
        ) : (
          <BriefingPending failed={failed === 'weekly'} retry={retry} t={t} />
        )
      ) : null}

      {section === 'stats' ? (
        <div className="space-y-3">
          <div className="flex gap-1.5">
            {([7, 30] as const).map((days) => (
              <button
                key={days}
                type="button"
                onClick={() => setStatsWindow(days)}
                className={cn(
                  'gn-mobile-capsule flex-1 justify-center',
                  statsWindow === days && 'border-[var(--ink)] font-semibold',
                )}
              >
                {t(`mobile.a3.briefing.window${days}` as const)}
              </button>
            ))}
          </div>
          {stats?.windowDays === statsWindow ? (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="gn-mobile-card p-2 text-center">
                  <p className="text-lg font-semibold">{stats.streakDays}</p>
                  <p className="text-xs text-[var(--muted)]">
                    {t('mobile.a3.briefing.streak', { days: stats.streakDays })}
                  </p>
                </div>
                <div className="gn-mobile-card p-2 text-center">
                  <p className="text-lg font-semibold">{stats.readToday}</p>
                  <p className="text-xs text-[var(--muted)]">{t('mobile.a3.briefing.readToday', { count: stats.readToday })}</p>
                </div>
                <div className="gn-mobile-card p-2 text-center">
                  <p className="text-lg font-semibold">{stats.readLast7d}</p>
                  <p className="text-xs text-[var(--muted)]">{t('mobile.a3.briefing.read7d', { count: stats.readLast7d })}</p>
                </div>
              </div>

              {stats.byCategory.length > 0 ? (
                <div className="gn-mobile-card p-3">
                  <p className="mb-1.5 text-xs font-semibold">{t('mobile.a3.briefing.stats')}</p>
                  <ul className="space-y-1">
                    {stats.byCategory.slice(0, 6).map((row) => (
                      <li key={row.category} className="flex items-center gap-2 text-xs">
                        <span className="w-20 shrink-0 truncate">{row.category}</span>
                        <span className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--rule)]">
                          <span
                            className="block h-full rounded-full bg-[var(--ink)]"
                            style={{ width: `${Math.min(100, (row.count / Math.max(1, stats.byCategory[0].count)) * 100)}%` }}
                          />
                        </span>
                        <span className="w-8 shrink-0 text-right">{row.count}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {stats.noisySources.length > 0 ? (
                <div className="gn-mobile-card p-3">
                  <p className="mb-1.5 flex items-center gap-1 text-xs font-semibold">
                    <VolumeX className="h-3.5 w-3.5" />
                    {t('mobile.a3.briefing.noisySources')}
                  </p>
                  <ul className="space-y-1 text-xs">
                    {stats.noisySources.slice(0, 5).map((row) => (
                      <li key={row.sourceLabel} className="flex justify-between gap-2">
                        <span className="truncate">{row.sourceLabel}</span>
                        <span className="shrink-0 text-[var(--muted)]">
                          {row.clicked}/{row.total}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void disableNoisy()}
                    className="gn-mobile-capsule mt-2"
                  >
                    {t('mobile.a3.briefing.disableNoisy')}
                  </button>
                </div>
              ) : null}
            </>
          ) : (
            <BriefingPending failed={failed === 'stats'} retry={retry} t={t} />
          )}
        </div>
      ) : null}
    </div>
  )
}
