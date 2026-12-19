import { useRequestScope } from '@/lib/use-request-scope'
import { MobileModalDialog } from './MobileModalDialog'
import { useCallback, useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, ListMusic, Moon, Play, RefreshCw, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { useMobileAudio } from '@/mobile/hooks/useMobileAudio'
import {
  clearMobileAudioQueue,
  listMobileAudioQueue,
  markMobileAudioQueueCurrent,
  moveMobileAudioQueueItem,
  removeMobileAudioQueueItem,
  type MobileAudioQueueView,
} from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'
import { MobileConfirmSheet } from './MobileConfirmSheet'
import type { MobileTranslateFn } from './time-format'

const SLEEP_OPTIONS = [15, 30, 45, 60] as const

interface MobileAudioQueueSheetProps {
  repo: MobileRepository | null
  open: boolean
  audio: ReturnType<typeof useMobileAudio>
  t: MobileTranslateFn
  onClose: () => void
  onShowToast: (msg: string) => void
}

function useAudioQueue({ repo, open, audio, t, onShowToast }: MobileAudioQueueSheetProps) {
  const [queue, setQueue] = useState<MobileAudioQueueView[]>([])
  const [busy, setBusy] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const audioKey = `${audio.state.mode}:${audio.state.title}`

  const playback = useRequestScope()
  const requests = useRequestScope(open, () => onShowToast(t('mobile.operationFailed')))
  const reloadQueue = useCallback(async () => {
    if (!repo) {
      setQueue([])
      return
    }
    const current = requests.begin()
    try {
      const rows = await listMobileAudioQueue(repo)
      if (current()) setQueue(rows)
    } catch {
      if (current()) requests.fail()
    }
  }, [repo, requests])

  useEffect(() => {
    if (busy) requests.begin() // Discard reads that predate a queue mutation.
    else if (open) void reloadQueue()
  }, [open, busy, audioKey, reloadQueue, requests])

  const handlePlay = async (item?: MobileAudioQueueView) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      if (item) {
        await markMobileAudioQueueCurrent(repo, item.id)
        if (!requests.active()) return
        await reloadQueue()
        if (!requests.active()) return
      }
      const res = await audio.startQueue()
      if (!requests.active()) return
      if (!res.ok) {
        onShowToast(res.error ?? t('mobile.a4.audioQueue.empty'))
      }
    } catch {
      requests.fail()
    } finally {
      playback.finish(setBusy)
    }
  }

  const changeQueue = async (change: (storage: MobileRepository) => Promise<unknown>) => {
    if (!repo || busy) return
    setBusy(true)
    try {
      await change(repo)
    } catch {
      requests.fail()
    } finally {
      playback.finish(setBusy)
    }
  }
  const handleMove = (id: string, delta: number) => changeQueue(storage => moveMobileAudioQueueItem(storage, id, delta))
  const handleRemove = (id: string) => changeQueue(storage => removeMobileAudioQueueItem(storage, id))

  const handleClear = async () => {
    if (!repo || busy) return
    setConfirmClear(false)
    setBusy(true)
    try {
      await clearMobileAudioQueue(repo)
      if (!requests.active()) return
      setQueue([])
      onShowToast(t('mobile.a4.audioQueue.cleared'))
    } catch {
      requests.fail()
    } finally {
      playback.finish(setBusy)
    }
  }

  return { queue, busy, confirmClear, setConfirmClear, handlePlay, handleMove, handleRemove, handleClear }
}

export function MobileAudioQueueSheet(props: MobileAudioQueueSheetProps) {
  const { open, audio, t, onClose, onShowToast } = props
  const { queue, busy, confirmClear, setConfirmClear, handlePlay, handleMove, handleRemove, handleClear } = useAudioQueue(props)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const sleepEndsAtMs = audio.state.sleepTimerEndsAtMs
  useEffect(() => {
    if (!open || sleepEndsAtMs === null) return
    setNowMs(Date.now())
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [open, sleepEndsAtMs])

  if (!open) return null
  const remainingMs = sleepEndsAtMs !== null ? Math.max(0, sleepEndsAtMs - nowMs) : null
  const remainingMinutes = remainingMs !== null ? Math.ceil(remainingMs / 60_000) : null

  const handleSleep = (minutes: number) => {
    audio.setSleepTimer(minutes)
    onShowToast(t('mobile.a4.audioQueue.sleepArmed', { minutes }))
  }

  const handleSleepOff = () => {
    audio.cancelSleepTimer()
    onShowToast(t('mobile.a4.audioQueue.sleepCancelled'))
  }

  return (
    <MobileModalDialog
      onDismiss={() => { if (!busy) onClose() }}
      className="gn-mobile-dialog fixed inset-0 z-50 flex h-full w-full items-end justify-center bg-black/35 p-0 sm:p-3"
      aria-label={t('mobile.a4.audioQueue.title')}
      data-testid="mobile-audio-queue-sheet"
    >
      <div className="gn-mobile-sheet flex max-h-[86dvh] w-full max-w-lg flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--rule)] p-4">
          <h2 className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
            <ListMusic className="h-4 w-4" />
            <span>{t('mobile.a4.audioQueue.title')}</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] text-[var(--muted)]"
            aria-label={t('mobile.a3.common.close')}
            data-testid="audio-queue-close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || queue.length === 0}
              onClick={() => void handlePlay()}
              className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--ink)] bg-[var(--ink)] px-3.5 text-xs font-medium text-[var(--canvas)] disabled:opacity-50"
              data-testid="audio-queue-play"
            >
              {busy ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              <span>{t('mobile.a4.audioQueue.playAll')}</span>
            </button>
            <button
              type="button"
              disabled={busy || queue.length === 0}
              onClick={() => setConfirmClear(true)}
              className="gn-mobile-touch inline-flex items-center gap-1.5 rounded-full border border-[var(--rule-strong)] px-3.5 text-xs font-medium text-[var(--muted)] disabled:opacity-50"
              data-testid="audio-queue-clear"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t('mobile.a4.audioQueue.clear')}</span>
            </button>
          </div>

          {queue.length === 0 ? (
            <p
              className="rounded-xl border border-dashed border-[var(--rule-strong)] p-4 text-center text-xs text-[var(--muted)]"
              data-testid="audio-queue-empty"
            >
              {t('mobile.a4.audioQueue.empty')}
            </p>
          ) : (
            <ul className="space-y-2" data-testid="audio-queue-list">
              {queue.map((item, index) => (
                <li
                  key={item.id}
                  className={cn(
                    'flex items-center gap-2 rounded-xl border p-3',
                    item.isCurrent
                      ? 'border-[var(--ink)] bg-[var(--canvas)]'
                      : 'border-[var(--rule)] bg-[var(--canvas)]',
                  )}
                  data-testid="audio-queue-item"
                  data-current={item.isCurrent ? 'true' : 'false'}
                >
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePlay(item)}
                    className="gn-mobile-touch min-w-0 flex-1 text-left disabled:opacity-50"
                  >
                    <span className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)]">
                      <span className="rounded-full border border-[var(--rule-strong)] px-2 py-0.5 text-xs text-[var(--ink)]">
                        {item.kind === 'podcast'
                          ? t('mobile.a4.audioQueue.kind.podcast')
                          : t('mobile.a4.audioQueue.kind.article')}
                      </span>
                      {item.isCurrent ? (
                        <span className="text-xs font-medium text-[var(--ink)]">
                          {t('mobile.a4.audioQueue.playing')}
                        </span>
                      ) : null}
                    </span>
                    <span className="mt-1 block truncate text-sm font-medium text-[var(--ink)]">
                      {item.title}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      disabled={busy || index === 0}
                      onClick={() => void handleMove(item.id, -1)}
                      className="gn-mobile-touch inline-flex items-center justify-center rounded-full text-[var(--muted)] disabled:opacity-30"
                      aria-label={t('mobile.a4.audioQueue.moveUp')}
                      data-testid="audio-queue-move-up"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || index === queue.length - 1}
                      onClick={() => void handleMove(item.id, 1)}
                      className="gn-mobile-touch inline-flex items-center justify-center rounded-full text-[var(--muted)] disabled:opacity-30"
                      aria-label={t('mobile.a4.audioQueue.moveDown')}
                      data-testid="audio-queue-move-down"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemove(item.id)}
                      className="gn-mobile-touch inline-flex items-center justify-center rounded-full text-[var(--muted)] disabled:opacity-30"
                      aria-label={t('mobile.a4.audioQueue.remove')}
                      data-testid="audio-queue-remove"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div
            className="space-y-2.5 rounded-xl border border-[var(--rule)] bg-[var(--canvas)] p-3"
            data-testid="audio-sleep-timer"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                <Moon className="h-3.5 w-3.5" />
                <span>{t('mobile.a4.audioQueue.sleepTimer')}</span>
              </p>
              {remainingMinutes !== null ? (
                <span className="text-xs font-medium text-[var(--ink)]" data-testid="audio-sleep-remaining">
                  {t('mobile.a4.audioQueue.sleepRemaining', { minutes: remainingMinutes })}
                </span>
              ) : null}
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {SLEEP_OPTIONS.map((minutes) => (
                <button
                  key={minutes}
                  type="button"
                  onClick={() => handleSleep(minutes)}
                  className="gn-mobile-touch rounded-lg border border-[var(--rule-strong)] bg-[var(--sheet)] px-1 text-xs font-medium text-[var(--ink)]"
                  data-testid={`sleep-timer-${minutes}`}
                >
                  {t('mobile.a4.audioQueue.sleepMinutes', { minutes })}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={remainingMs === null}
              onClick={handleSleepOff}
              className="gn-mobile-touch w-full rounded-lg border border-[var(--rule)] px-3 text-xs font-medium text-[var(--muted)] disabled:opacity-40"
              data-testid="sleep-timer-off"
            >
              {t('mobile.a4.audioQueue.sleepOff')}
            </button>
          </div>
        </div>
      </div>

      <MobileConfirmSheet
        open={confirmClear}
        title={t('mobile.a4.audioQueue.clear')}
        message={t('mobile.a4.audioQueue.clearConfirm')}
        danger
        t={t}
        onConfirm={() => void handleClear()}
        onCancel={() => setConfirmClear(false)}
      />
    </MobileModalDialog>
  )
}
