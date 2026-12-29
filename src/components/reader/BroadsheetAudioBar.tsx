import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { ListMusic, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, Square } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { getBroadsheetAudio } from '@/lib/broadsheet-audio'
import { useSettings } from '@/settings/store'
import { reserveBroadsheetDock } from './audio-dock-clearance'

const RATE_OPTIONS = [0.8, 1, 1.2, 1.5, 1.75, 2] as const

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
 * 停靠于主工作区底部的极简纸面听读播控条：零玻璃宿主、跨视图不中断。
 */
export function BroadsheetAudioBar() {
  const { t } = useI18n()
  const { settings } = useSettings()
  const audio = useMemo(() => getBroadsheetAudio(), [])
  useEffect(() => {
    audio.configure(settings.reading.tts ?? {})
  }, [audio, settings.reading.tts])
  const snapshot = useSyncExternalStore(
    (listener) => audio.subscribe(listener),
    () => audio.getSnapshot(),
    () => audio.getSnapshot(),
  )
  const dockRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const dock = dockRef.current
    if (!snapshot.active || !dock) return
    return reserveBroadsheetDock(dock)
  }, [snapshot.active, snapshot.kind])
  if (!snapshot.active) return null
  const openQueue = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gn:open-audio-queue'))
    }
  }
  const current = snapshot.segments[snapshot.currentIndex]
  const isPlaying = snapshot.state === 'playing'
  const isPodcast = snapshot.kind === 'podcast'
  const noSystemVoice = snapshot.error === 'no_system_voice'
  const noticeKey =
    typeof snapshot.notice === 'string' && snapshot.notice.startsWith('tts-fallback:')
      ? 'r20.audio.fallbackNotice'
      : noSystemVoice
        ? 'r20.audio.noSystemVoice'
        : null
  const openAudioSettings = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gn:open-audio-settings'))
    }
  }

  if (isPodcast) {
    const maxDuration = snapshot.durationSec > 0 ? snapshot.durationSec : Math.max(snapshot.positionSec, 1)
    return (
      <div
        ref={dockRef}
        role="region"
        aria-label={t('r21.podcast.barLabel')}
        data-broadsheet-audio-bar=""
        data-podcast-bar=""
        className="pointer-events-auto fixed bottom-4 left-1/2 z-40 w-[min(680px,calc(100vw-260px))] -translate-x-1/2 rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--paper)] px-3 py-2 shadow-[var(--shadow-popover)]"
      >
        <div className="flex items-center gap-2">
          <span className="gn-meta shrink-0 font-semibold text-[var(--accent)]">{t('r21.podcast.badge')}</span>
          <span className="gn-caption min-w-0 flex-1 truncate text-[var(--ink)]" title={snapshot.queueTitle}>
            {snapshot.queueTitle}
          </span>
          <span className="gn-meta shrink-0 font-mono text-[var(--ink-muted)]">
            {formatClock(snapshot.positionSec)} / {formatClock(snapshot.durationSec)}
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <EditorialButton type="button" aria-label={t('r21.podcast.back15')} title={t('r21.podcast.back15')} variant="icon" className="size-7" onClick={() => audio.skipPodcast(-15)}>
              <RotateCcw size={14} aria-hidden />
            </EditorialButton>
            <EditorialButton type="button" aria-label={isPlaying ? t('r20.audio.pause') : t('r20.audio.resume')} title={isPlaying ? t('r20.audio.pause') : t('r20.audio.resume')} variant="icon" className="size-7" onClick={() => audio.toggle()}>
              {isPlaying ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
            </EditorialButton>
            <EditorialButton type="button" aria-label={t('r21.podcast.forward30')} title={t('r21.podcast.forward30')} variant="icon" className="size-7" onClick={() => audio.skipPodcast(30)}>
              <RotateCw size={14} aria-hidden />
            </EditorialButton>
            <EditorialButton type="button" aria-label={t('r23.audio.queue')} title={t('r23.audio.queue')} variant="icon" className="size-7" onClick={openQueue}>
              <ListMusic size={14} aria-hidden />
            </EditorialButton>
            <EditorialButton type="button" aria-label={t('r20.audio.stop')} title={t('r20.audio.stop')} variant="icon" className="size-7" onClick={() => audio.stop()}>
              <Square size={14} aria-hidden />
            </EditorialButton>
            <label className="gn-meta ml-1 flex items-center gap-1 text-[var(--ink-muted)]">
              <span>{t('r20.audio.rate')}</span>
              <select
                aria-label={t('r20.audio.rate')}
                className="gn-caption cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-1 py-0.5 text-[var(--ink)]"
                value={snapshot.rate}
                onChange={(event) => audio.setRate(Number(event.target.value))}
              >
                {RATE_OPTIONS.map((rate) => (
                  <option key={rate} value={rate}>{rate}x</option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <input
          type="range"
          aria-label={t('r21.podcast.progress')}
          min={0}
          max={Math.round(maxDuration)}
          step={1}
          value={Math.min(Math.round(snapshot.positionSec), Math.round(maxDuration))}
          onChange={(event) => audio.seekPodcast(Number(event.target.value))}
          className="mt-1.5 h-1.5 w-full cursor-pointer accent-[var(--accent)]"
        />
        {snapshot.error && (
          <p className="gn-meta mt-1 border-t border-[var(--rule)] pt-1 text-[var(--ink-muted)]" role="status">{snapshot.error}</p>
        )}
      </div>
    )
  }

  const renderPlaybackControls = () => (
    <div
      ref={dockRef}
      role="region"
      aria-label={t('r20.audio.barLabel')}
      data-broadsheet-audio-bar=""
      className="pointer-events-auto fixed bottom-4 left-1/2 z-40 w-[min(680px,calc(100vw-260px))] -translate-x-1/2 rounded-[var(--r-md)] border border-[var(--rule-strong)] bg-[var(--paper)] px-3 py-2 shadow-[var(--shadow-popover)]"
    >
      <div className="flex items-center gap-2">
        <span className="gn-meta shrink-0 font-semibold text-[var(--accent)]">
          {noSystemVoice ? t('r20.audio.voiceUnavailable') : t('r20.audio.playingLabel')}
        </span>
        <span className="gn-caption min-w-0 flex-1 truncate text-[var(--ink)]" title={current?.text ?? ''}>
          {snapshot.queueTitle}
          {current && !noSystemVoice ? ` · ${t('r20.audio.currentSegment', { current: snapshot.currentIndex + 1, total: snapshot.total })}` : ''}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <EditorialButton
            type="button"
            aria-label={t('r20.audio.prev')}
            title={t('r20.audio.prev')}
            variant="icon" className="size-7"
            onClick={() => audio.previous()}
          >
            <SkipBack size={14} aria-hidden />
          </EditorialButton>
          <EditorialButton
            type="button"
            aria-label={isPlaying ? t('r20.audio.pause') : t('r20.audio.resume')}
            title={isPlaying ? t('r20.audio.pause') : t('r20.audio.resume')}
            variant="icon" className="size-7"
            onClick={() => audio.toggle()}
          >
            {isPlaying ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          </EditorialButton>
          <EditorialButton
            type="button"
            aria-label={t('r20.audio.next')}
            title={t('r20.audio.next')}
            variant="icon" className="size-7"
            onClick={() => audio.next()}
          >
            <SkipForward size={14} aria-hidden />
          </EditorialButton>
          <EditorialButton
            type="button"
            aria-label={t('r20.audio.stop')}
            title={t('r20.audio.stop')}
            variant="icon" className="size-7"
            onClick={() => audio.stop()}
          >
            <Square size={14} aria-hidden />
          </EditorialButton>
          <EditorialButton
            type="button"
            aria-label={t('r23.audio.queue')}
            title={t('r23.audio.queue')}
            variant="icon" className="size-7"
            onClick={openQueue}
          >
            <ListMusic size={14} aria-hidden />
          </EditorialButton>
          <label className="gn-meta ml-1 flex items-center gap-1 text-[var(--ink-muted)]">
            <span>{t('r20.audio.rate')}</span>
            <select
              aria-label={t('r20.audio.rate')}
              className="gn-caption cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-1 py-0.5 text-[var(--ink)]"
              value={snapshot.rate}
              onChange={(event) => audio.setRate(Number(event.target.value))}
            >
              {RATE_OPTIONS.map((rate) => (
                <option key={rate} value={rate}>{rate}x</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {(noticeKey || snapshot.error) && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--rule)] pt-1.5">
          <p className="gn-meta min-w-0 flex-1 text-[var(--ink-muted)]" role="status">
            {noticeKey ? t(noticeKey) : snapshot.error}
          </p>
          {noSystemVoice && (
            <EditorialButton
              type="button"
              onClick={openAudioSettings}
              variant="link" className="gn-meta shrink-0 rounded-[var(--r-sm)] border border-[var(--rule)] px-2 py-0.5 font-medium text-[var(--accent)] hover:underline"
            >{t('r20.audio.switchEngine')}</EditorialButton>
          )}
        </div>
      )}
    </div>
  )

  return (
    renderPlaybackControls()
  )
}
