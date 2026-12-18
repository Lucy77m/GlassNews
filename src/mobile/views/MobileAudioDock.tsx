import { useState } from 'react'
import type { useMobileAudio } from '@/mobile/hooks/useMobileAudio'
import type { MobileRepository } from '@/mobile/storage'
import { MobileAudioMiniBar } from './MobileAudioMiniBar'
import { MobileAudioQueueSheet } from './MobileAudioQueueSheet'
import type { MobileTranslateFn } from './time-format'

interface MobileAudioDockProps {
  repo: MobileRepository | null
  audio: ReturnType<typeof useMobileAudio>
  t: MobileTranslateFn
  onOpenArticle: (url: string, title: string) => void
  onShowToast: (msg: string) => void
}

/** Stage A4 W5 — audio mini bar + expandable listen queue / sleep timer sheet. */
export function MobileAudioDock({ repo, audio, t, onOpenArticle, onShowToast }: MobileAudioDockProps) {
  const [queueOpen, setQueueOpen] = useState(false)
  return (
    <>
      <MobileAudioMiniBar
        audio={audio.state}
        t={t}
        onTogglePlayPause={() => void audio.togglePlayPause()}
        onSeekRelative={(d) => void audio.seekRelative(d)}
        onStepParagraph={(d) => void audio.stepParagraph(d)}
        onSetRate={(r) => void audio.setRate(r)}
        onStop={() => void audio.stop()}
        onOpenArticle={onOpenArticle}
        onOpenQueue={() => setQueueOpen(true)}
      />
      <MobileAudioQueueSheet
        repo={repo}
        open={queueOpen}
        audio={audio}
        t={t}
        onClose={() => setQueueOpen(false)}
        onShowToast={onShowToast}
      />
    </>
  )
}
