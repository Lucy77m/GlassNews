import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MobileAudioController,
  startMobileAudioQueue,
  type MobileAudioQueuePlaybackOptions,
  type MobileAudioStateSnapshot,
  type StartPodcastInput,
  type StartTtsInput,
} from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'

export function useMobileAudio(repo: MobileRepository | null) {
  const [initialController] = useState(() => new MobileAudioController())
  const controllerRef = useRef<MobileAudioController>(initialController)

  const [state, setState] = useState<MobileAudioStateSnapshot>(() => initialController.getState())

  useEffect(() => {
    const controller = controllerRef.current!
    const unsub = controller.subscribe((next) => setState(next))
    return () => {
      unsub()
    }
  }, [])

  useEffect(() => {
    if (!repo) return
    const prev = controllerRef.current
    if (prev) {
      void prev.stop()
      prev.dispose()
    }
    const nextController = new MobileAudioController({ repo })
    controllerRef.current = nextController
    setState(nextController.getState())
    const unsub = nextController.subscribe((snap) => setState(snap))
    return () => {
      unsub()
      nextController.dispose()
    }
  }, [repo])

  const startTts = useCallback(async (input: StartTtsInput) => {
    return controllerRef.current?.startTts(input) ?? false
  }, [])

  const startPodcast = useCallback(async (input: StartPodcastInput) => {
    return controllerRef.current?.startPodcast(input) ?? false
  }, [])

  const togglePlayPause = useCallback(async () => {
    await controllerRef.current?.togglePlayPause()
  }, [])

  const setRate = useCallback(async (rate: number) => {
    await controllerRef.current?.setRate(rate)
  }, [])

  const seekRelative = useCallback(async (deltaSec: number) => {
    await controllerRef.current?.seekRelative(deltaSec)
  }, [])

  const stepParagraph = useCallback(async (delta: number) => {
    await controllerRef.current?.stepParagraph(delta)
  }, [])

  const stop = useCallback(async () => {
    await controllerRef.current?.stop()
  }, [])

  const startQueue = useCallback(
    async (options?: MobileAudioQueuePlaybackOptions) => {
      if (!repo || !controllerRef.current) {
        return { ok: false, error: 'Audio queue is unavailable' }
      }
      return startMobileAudioQueue(repo, controllerRef.current, options)
    },
    [repo],
  )

  const setSleepTimer = useCallback((minutes: number) => {
    controllerRef.current?.setSleepTimer(minutes)
  }, [])

  const cancelSleepTimer = useCallback(() => {
    controllerRef.current?.cancelSleepTimer()
  }, [])

  return useMemo(
    () => ({
      state,
      startTts,
      startPodcast,
      togglePlayPause,
      setRate,
      seekRelative,
      stepParagraph,
      stop,
      startQueue,
      setSleepTimer,
      cancelSleepTimer,
    }),
    [
      state,
      startTts,
      startPodcast,
      togglePlayPause,
      setRate,
      seekRelative,
      stepParagraph,
      stop,
      startQueue,
      setSleepTimer,
      cancelSleepTimer,
    ],
  )
}
