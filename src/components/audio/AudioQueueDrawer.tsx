import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Clock,
  ListMusic,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react'
import type { AudioPlaybackState } from '@/contracts/r21'
import {
  BROADSHEET_SLEEP_MODES,
  getBroadsheetAudio,
  type BroadsheetSleepMode,
} from '@/lib/broadsheet-audio'
import { getR23Bridge } from '@/platform/r23-bridge'
import { useI18n } from '@/i18n/useI18n'
import type { I18nKey } from '@/i18n'

const SLEEP_LABEL_KEYS: Record<BroadsheetSleepMode, I18nKey> = {
  off: 'r23.audio.sleepOff',
  '15': 'r23.audio.sleep15',
  '30': 'r23.audio.sleep30',
  '60': 'r23.audio.sleep60',
  end: 'r23.audio.sleepEnd',
}

function formatClock(rawSec: number): string {
  const total = Math.max(0, Math.floor(Number.isFinite(rawSec) ? rawSec : 0))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

/**
 * 听读与播客队列抽屉：待播队列排序/移除/切换/清空、睡眠定时与播客断点续播。
 * 零玻璃宿主；仅由用户主动打开，关闭后清理倒计时定时器。
 */
export function AudioQueueDrawer() {
  const { t } = useI18n()
  const audio = useMemo(() => getBroadsheetAudio(), [])
  const snapshot = useSyncExternalStore(
    (listener) => audio.subscribe(listener),
    () => audio.getSnapshot(),
    () => audio.getSnapshot(),
  )
  const [open, setOpen] = useState(false)
  const [recent, setRecent] = useState<AudioPlaybackState[]>([])
  const [loadingRecent, setLoadingRecent] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())

  const refreshRecent = useCallback(async () => {
    const bridge = getR23Bridge()
    if (!bridge?.audio?.recentStates) {
      setRecent([])
      return
    }
    setLoadingRecent(true)
    try {
      const list = await bridge.audio.recentStates({ kind: 'podcast', limit: 8 })
      setRecent(Array.isArray(list) ? list : [])
    } catch {
      setRecent([])
    } finally {
      setLoadingRecent(false)
    }
  }, [])

  useEffect(() => {
    const handler = () => {
      setOpen(true)
      void refreshRecent()
    }
    window.addEventListener('gn:open-audio-queue', handler)
    return () => window.removeEventListener('gn:open-audio-queue', handler)
  }, [refreshRecent])

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  useEffect(() => {
    if (!open || !snapshot.sleepTimerEndsAt) return
    setNowMs(Date.now())
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [open, snapshot.sleepTimerEndsAt])

  if (!open) return null

  const isPodcast = snapshot.kind === 'podcast'
  const sleepMode = snapshot.sleepTimerMode ?? 'off'
  const sleepEndsAt = snapshot.sleepTimerEndsAt ?? null
  const sleepRemaining = sleepEndsAt
    ? Math.max(0, Math.ceil((sleepEndsAt - nowMs) / 1000))
    : 0

  const removeRecent = async (audioUrl: string) => {
    const bridge = getR23Bridge()
    if (!bridge?.audio?.removeState) return
    try {
      await bridge.audio.removeState(audioUrl)
      setRecent((prev) => prev.filter((item) => item.audioUrl !== audioUrl))
    } catch {
      // ignore remove failure
    }
  }

  return (
    <aside
      role="dialog"
      aria-label={t('r23.audio.queueTitle')}
      data-audio-queue-drawer=""
      className="fixed right-4 top-20 z-50 flex max-h-[calc(100vh-140px)] w-[min(360px,calc(100vw-32px))] flex-col overflow-hidden rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--paper)] shadow-[var(--shadow-popover)]"
    >
      <header className="flex items-center justify-between gap-2 border-b border-[var(--rule)] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <ListMusic size={14} className="shrink-0 text-[var(--accent)]" aria-hidden />
          <h2 className="gn-caption min-w-0 truncate font-semibold text-[var(--ink)]">
            {t('r23.audio.queueTitle')}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {snapshot.active && (
            <button
              type="button"
              className="gn-icon-btn size-7"
              aria-label={snapshot.state === 'playing' ? t('r20.audio.pause') : t('r20.audio.resume')}
              title={snapshot.state === 'playing' ? t('r20.audio.pause') : t('r20.audio.resume')}
              onClick={() => audio.toggle()}
            >
              {snapshot.state === 'playing' ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            </button>
          )}
          <button
            type="button"
            className="gn-icon-btn size-7"
            aria-label={t('common.close')}
            title={t('common.close')}
            onClick={() => setOpen(false)}
          >
            <X size={14} aria-hidden />
          </button>
        </div>
      </header>

      <div className="gn-scroll-fade min-h-0 flex-1 space-y-4 overflow-y-auto px-3.5 py-3">
        <section aria-label={t('r23.audio.nowPlaying')} className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="gn-meta font-semibold uppercase tracking-wide text-[var(--ink-subtle)]">
              {t('r23.audio.nowPlaying')}
            </h3>
            {snapshot.active && (
              <button
                type="button"
                className="gn-reader-mini-btn"
                onClick={() => audio.clearQueue()}
              >
                <Trash2 size={12} aria-hidden />
                <span>{t('r23.audio.clearQueue')}</span>
              </button>
            )}
          </div>
          {!snapshot.active ? (
            <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2.5">
              <p className="gn-caption text-[var(--ink)]">{t('r23.audio.queueEmpty')}</p>
              <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('r23.audio.queueEmptyHint')}</p>
            </div>
          ) : isPodcast ? (
            <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-3 py-2.5">
              <p className="gn-caption truncate text-[var(--ink)]" title={snapshot.queueTitle}>
                {snapshot.queueTitle}
              </p>
              <p className="gn-meta mt-1 font-mono tabular-nums text-[var(--ink-muted)]">
                {formatClock(snapshot.positionSec)} / {formatClock(snapshot.durationSec)}
              </p>
            </div>
          ) : (
            <ol className="space-y-1">
              {snapshot.segments.map((segment, index) => {
                const isCurrent = index === snapshot.currentIndex
                return (
                  <li
                    key={`${segment.id}-${index}`}
                    className="flex items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-1"
                  >
                    <button
                      type="button"
                      aria-current={isCurrent ? 'true' : undefined}
                      title={t('r23.audio.jumpTo')}
                      onClick={() => audio.jumpTo(index)}
                      className={`min-w-0 flex-1 truncate px-1 text-left gn-caption ${isCurrent ? 'font-semibold text-[var(--accent)]' : 'text-[var(--ink)]'}`}
                    >
                      {index + 1}. {segment.text}
                    </button>
                    <button
                      type="button"
                      className="gn-icon-btn size-6 shrink-0"
                      aria-label={t('r23.audio.moveUp')}
                      title={t('r23.audio.moveUp')}
                      disabled={index === 0}
                      onClick={() => audio.moveSegment(index, -1)}
                    >
                      <ArrowUp size={12} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="gn-icon-btn size-6 shrink-0"
                      aria-label={t('r23.audio.moveDown')}
                      title={t('r23.audio.moveDown')}
                      disabled={index === snapshot.segments.length - 1}
                      onClick={() => audio.moveSegment(index, 1)}
                    >
                      <ArrowDown size={12} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="gn-icon-btn size-6 shrink-0"
                      aria-label={t('r23.audio.removeSegment')}
                      title={t('r23.audio.removeSegment')}
                      onClick={() => audio.removeSegment(index)}
                    >
                      <X size={12} aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
        </section>

        <section aria-label={t('r23.audio.sleepTimer')} className="space-y-2">
          <h3 className="gn-meta font-semibold uppercase tracking-wide text-[var(--ink-subtle)]">
            {t('r23.audio.sleepTimer')}
          </h3>
          <div className="gn-pill-strip" role="group" aria-label={t('r23.audio.sleepTimer')}>
            {BROADSHEET_SLEEP_MODES.map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={sleepMode === mode}
                onClick={() => audio.setSleepTimer(mode)}
                className={sleepMode === mode ? 'gn-filter-pill gn-filter-pill-active' : 'gn-filter-pill'}
              >
                {t(SLEEP_LABEL_KEYS[mode])}
              </button>
            ))}
          </div>
          {sleepEndsAt ? (
            <p className="gn-meta inline-flex items-center gap-1 text-[var(--ink-muted)]" role="status">
              <Clock size={12} aria-hidden />
              <span>{t('r23.audio.sleepRemaining', { time: formatClock(sleepRemaining) })}</span>
            </p>
          ) : null}
        </section>

        <section aria-label={t('r23.audio.recentPodcasts')} className="space-y-2">
          <h3 className="gn-meta font-semibold uppercase tracking-wide text-[var(--ink-subtle)]">
            {t('r23.audio.recentPodcasts')}
          </h3>
          {loadingRecent ? (
            <p className="gn-meta text-[var(--ink-subtle)]">{t('common.loading')}</p>
          ) : recent.length === 0 ? (
            <p className="gn-meta text-[var(--ink-subtle)]">{t('r23.audio.recentEmpty')}</p>
          ) : (
            <ul className="space-y-1">
              {recent.map((state) => (
                <li
                  key={state.audioUrl}
                  className="flex items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] px-1.5 py-1"
                >
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    aria-label={t('r23.audio.resumePodcast')}
                    title={state.audioUrl}
                    onClick={() =>
                      audio.playPodcast(state.audioUrl, state.audioUrl, {
                        startPositionSec: state.positionSec,
                        durationSec: state.durationSec,
                        rate: state.rate,
                      })
                    }
                  >
                    <RotateCcw size={12} className="shrink-0 text-[var(--accent)]" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="gn-caption block truncate text-[var(--ink)]">{state.audioUrl}</span>
                      <span className="gn-meta block font-mono tabular-nums text-[var(--ink-muted)]">
                        {formatClock(state.positionSec)} / {formatClock(state.durationSec)} · {state.rate}x
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="gn-icon-btn size-6 shrink-0"
                    aria-label={t('r23.audio.removeRecent')}
                    title={t('r23.audio.removeRecent')}
                    onClick={() => void removeRecent(state.audioUrl)}
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </aside>
  )
}
