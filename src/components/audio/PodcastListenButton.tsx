import { EditorialButton } from '@/components/common/EditorialButton'
import { Headphones } from 'lucide-react'
import { useI18n } from '@/i18n/useI18n'
import { getBroadsheetAudio } from '@/lib/broadsheet-audio'
import { cn } from '@/lib/utils'

interface PodcastListenButtonProps {
  audioUrl?: string
  title: string
  durationSec?: number
  className?: string
  iconOnly?: boolean
}

/** R21：紧凑「收听播客」按钮（零玻璃宿主），点击即在大报播控条直通播放音频流。 */
export function PodcastListenButton({ audioUrl, title, durationSec, className, iconOnly = false }: PodcastListenButtonProps) {
  const { t } = useI18n()
  if (!audioUrl) return null
  return (
    <EditorialButton
      type="button"
      aria-label={t('r21.podcast.listen')}
      title={t('r21.podcast.listen')}
      data-podcast-listen={audioUrl}
      variant="plain" className={cn(
 'gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-sm)] border border-[var(--rule)] px-1.5 py-0.5 text-[var(--ink-muted)] hover:border-[var(--rule-strong)] hover:text-[var(--ink)]',
 className,
 )}
      onClick={(event) => {
        event.stopPropagation()
        getBroadsheetAudio().playPodcast(audioUrl, title, durationSec ? { durationSec } : {})
      }}
    >
      <Headphones size={14} aria-hidden />
      {!iconOnly && t('r21.podcast.listen')}
    </EditorialButton>
  )
}
