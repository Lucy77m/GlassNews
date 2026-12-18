import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MobileAudioController,
  type MobileAudioStateSnapshot,
  type StartPodcastInput,
  type StartTtsInput,
} from '@/mobile/engine'
import type { MobileRepository } from '@/mobile/storage'

export function useMobileAudio(repo: MobileRepository | null) {
  const controllerRef = useRef<MobileAudioController | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new MobileAudioController()
  }

  const [state, setState] = useState<MobileAudioStateSnapshot>(() =>
    controllerRef.current!.getState(),
  )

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
    }),
    [state, startTts, startPodcast, togglePlayPause, setRate, seekRelative, stepParagraph, stop],
  )
}
