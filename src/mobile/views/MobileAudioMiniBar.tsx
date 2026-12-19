import {
  ChevronLeft,
  ChevronRight,
  Headphones,
  ListMusic,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  X,
} from 'lucide-react'
import type { MobileAudioStateSnapshot } from '@/mobile/engine'
import type { MobileTranslateFn } from './time-format'

const AUDIO_RATES = [0.8, 1.0, 1.25, 1.5, 2.0] as const

function formatSec(sec: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0))
  const m = Math.floor(safe / 60)
  const s = safe % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

interface MobileAudioMiniBarProps {
  audio: MobileAudioStateSnapshot
  t: MobileTranslateFn
  onTogglePlayPause: () => void
  onSeekRelative: (deltaSec: number) => void
  onStepParagraph: (delta: number) => void
  onSetRate: (rate: number) => void
  onStop: () => void
  onOpenArticle?: (url: string, title: string) => void
  onOpenQueue?: () => void
}

export function MobileAudioMiniBar({
  audio,
  t,
  onTogglePlayPause,
  onSeekRelative,
  onStepParagraph,
  onSetRate,
  onStop,
  onOpenArticle,
  onOpenQueue,
}: MobileAudioMiniBarProps) {
  if (audio.mode === 'idle') return null

  const cycleRate = () => {
    const idx = AUDIO_RATES.findIndex((r) => Math.abs(r - audio.rate) < 0.05)
    const next = AUDIO_RATES[(idx + 1) % AUDIO_RATES.length] ?? 1.0
    onSetRate(next)
  }

  const isPlaying = audio.status === 'playing'
  const progressText =
    audio.mode === 'tts'
      ? t('mobile.a2.audio.paraProgress', {
          current: Math.min(audio.paragraphIndex + 1, Math.max(1, audio.paragraphCount)),
          total: Math.max(1, audio.paragraphCount),
        })
      : `${formatSec(audio.positionSec)} / ${formatSec(audio.durationSec)}`

  return (
    <aside
      className="gn-mobile-audio-bar px-3 py-1.5"
      aria-label={t('mobile.a2.audio.listen')}
      data-testid="mobile-audio-mini-bar"
    >
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (audio.articleUrl && onOpenArticle) {
              onOpenArticle(audio.articleUrl, audio.title)
            }
          }}
          className="gn-mobile-touch flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--rule-strong)] px-2 py-0.5 text-xs font-medium">
            {audio.mode === 'podcast' ? (
              <Headphones className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
            <span>
              {audio.mode === 'podcast'
                ? t('mobile.a2.audio.podcastBadge')
                : t('mobile.a2.audio.ttsBadge')}
            </span>
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-[var(--ink)]">{audio.title}</p>
            <p className="truncate text-xs text-[var(--muted)]">
              {audio.errorMessage ? audio.errorMessage : progressText}
            </p>
          </div>
        </button>

        {audio.mode === 'podcast' ? (
          <button
            type="button"
            onClick={() => onSeekRelative(-15)}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full px-2 text-xs text-[var(--ink)]"
            aria-label={t('mobile.a2.audio.back15')}
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onStepParagraph(-1)}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full px-2 text-xs text-[var(--ink)]"
            aria-label={t('mobile.a2.audio.prevPara')}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
        )}

        <button
          type="button"
          onClick={onTogglePlayPause}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--ink)] bg-[var(--ink)] px-2.5 text-[var(--canvas)]"
          aria-label={isPlaying ? t('mobile.a2.audio.pause') : t('mobile.a2.audio.play')}
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
        </button>

        {audio.mode === 'podcast' ? (
          <button
            type="button"
            onClick={() => onSeekRelative(30)}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full px-2 text-xs text-[var(--ink)]"
            aria-label={t('mobile.a2.audio.forward30')}
          >
            <RotateCw className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onStepParagraph(1)}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full px-2 text-xs text-[var(--ink)]"
            aria-label={t('mobile.a2.audio.nextPara')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        )}

        {onOpenQueue ? (
          <button
            type="button"
            onClick={onOpenQueue}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full px-2 text-[var(--ink)]"
            aria-label={t('mobile.a4.audioQueue.open')}
            data-testid="mobile-audio-queue-open"
          >
            <ListMusic className="h-4 w-4" />
          </button>
        ) : null}

        <button
          type="button"
          onClick={cycleRate}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] px-2 text-xs font-medium text-[var(--ink)]"
        >
          {`${audio.rate}x`}
        </button>

        <button
          type="button"
          onClick={onStop}
          className="gn-mobile-touch inline-flex items-center justify-center rounded-full px-2 text-[var(--muted)]"
          aria-label={t('mobile.a2.audio.close')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </aside>
  )
}
