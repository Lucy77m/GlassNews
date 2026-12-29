import { EditorialButton } from '@/components/common/EditorialButton'
import { useEffect, useRef, useState } from 'react'
import type { BurstRadarSnapshot } from '@/contracts/lifecycle'
import type { TopicCategory } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import { cn } from '@/lib/utils'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { useI18n } from '@/i18n/useI18n'

import { BurstRadarContent, type RadarBoardKey } from './BurstRadarBoards'

type BurstRadarViewProps = {
  revision?: number
  category?: TopicCategory
  onSelectTopic: (topicId: string) => void
  onExplore?: () => void
  className?: string
}

export function BurstRadarView({ category = 'all', onSelectTopic, onExplore, className, revision }: BurstRadarViewProps) {
  const { t } = useI18n()
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const [snapshot, setSnapshot] = useState<BurstRadarSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [board, setBoard] = useState<RadarBoardKey>('surging')
  const [reloadToken, setReloadToken] = useState(0)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const backend = getPlatformAdapter().backend
    if (!backend.getBurstRadar) {
      setLoading(false)
      return
    }
    void backend
      .getBurstRadar({ windowHours: 24, category })
      .then((result) => {
        if (cancelled) return
        setSnapshot(result)
        setLoading(false)
      })
      .catch((reason: unknown) => {
        if (cancelled) return
        setError(reason instanceof Error ? reason.message : t('pulse.failedToReadOutbreakHot'))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [category, reloadToken, revision, t])

  const retry = () => setReloadToken(value => value + 1)

  return (
    <div className={cn('relative flex min-h-0 flex-1 flex-col', className)}>
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10">
      <div className="mx-auto max-w-[900px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--rule)] pb-2">
          <div>
            <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('pulse.24hExplosiveHotList')}</h1>
            <p className="gn-meta mt-1 text-[var(--ink-muted)]">{t('pulse.zeroAiDeterministicStatistics24')}</p>
          </div>
          <EditorialButton
            type="button"
            onClick={retry}
            variant="plain" className="gn-meta rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >{t('pulse.recalculate')}</EditorialButton>
        </div>

        <BurstRadarContent loading={loading} error={error} snapshot={snapshot} board={board}
          onChangeBoard={setBoard} onSelectTopic={onSelectTopic} onExplore={onExplore} onRetry={retry} />
      </div>
    </div>
    <ScrollToTopButton scrollRef={scrollRef} resetKey={category + ':' + board + ':' + (revision ?? reloadToken)} />
    </div>
  )
}
