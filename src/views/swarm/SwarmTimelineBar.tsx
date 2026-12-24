import { Pause, Play, RotateCcw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassSlideToConfirm } from '@/components/liquid-glass'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'

type SwarmTimelineBarProps = {
  currentHour: number
  hour: number
  stepHour: number
  playing: boolean
  onTogglePlay: () => void
  onHourChange: (hour: number) => void
  ticks: number[]
  accentColor: string
  hasConditions: boolean
  conditionCount: number
  shockHour: 0 | 12 | 24
  running: boolean
  predictionReady: boolean
  predictionSaved: boolean
  onResetConditions: () => void
  onSavePrediction: () => void
  onFork: () => Promise<void>
  error?: string
  compact: boolean
}

export function SwarmTimelineBar({
  currentHour,
  hour,
  stepHour,
  playing,
  onTogglePlay,
  onHourChange,
  ticks,
  accentColor,
  hasConditions,
  conditionCount,
  shockHour,
  running,
  predictionReady,
  predictionSaved,
  onResetConditions,
  onSavePrediction,
  onFork,
  error,
  compact,
}: SwarmTimelineBarProps) {
  const { t } = useI18n()
  return (
    <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface-tint)]/70 px-7 py-3">
      <div className={cn(compact && 'mx-auto w-full max-w-[960px]')}>
        <div className="flex flex-wrap items-center gap-3">
          <EditorialButton
            variant="secondary"
            size="sm"
            iconOnly
            aria-label={playing ? t('aiDesk.pauseTimelinePlayback') : t('aiDesk.autoplay72HoursOfEvolution')}
            icon={playing ? <Pause size={14} /> : <Play size={14} />}
            onClick={onTogglePlay}
          />

          <div className="gn-ui w-[72px] shrink-0 font-semibold text-[var(--ink)] tabular-nums">
            +{currentHour}h
          </div>

          <input
            type="range"
            aria-label={t('aiDesk.deductionTimeline')}
            min={0}
            max={72}
            step={stepHour}
            value={hour}
            onChange={(event) => onHourChange(Number(event.target.value))}
            className="h-1.5 min-w-[160px] flex-1 cursor-pointer appearance-none rounded-full bg-[var(--track-well)]"
            style={{ accentColor }}
          />

          <div
            role="group"
            aria-label={t('aiDesk.quickSwitchingOfTimeNodes')}
            className="gn-meta flex shrink-0 items-center gap-0.5 rounded-[var(--r-sm)] bg-[var(--segment-track)] p-0.5 text-[var(--ink-subtle)] tabular-nums"
          >
            {ticks.map((tick) => (
              <button
                key={tick}
                type="button"
                aria-pressed={currentHour === tick}
                onClick={() => onHourChange(tick)}
                className={cn(
                  'inline-flex min-h-6 cursor-pointer items-center rounded-[6px] px-2 py-0.5 transition-[background-color,color,box-shadow] duration-150',
                  currentHour === tick
                    ? 'bg-[var(--surface)] font-semibold text-[var(--ink)] shadow-[var(--segment-shadow)]'
                    : 'hover:text-[var(--ink)]',
                )}
              >
                +{tick}h
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] pt-2.5">
          <div className="gn-meta min-w-[180px] flex-1 text-[var(--ink-subtle)]">
            {hasConditions ? (
              <span className="text-[var(--accent)]">{t('aiDesk.conditionsToBeForked')}{' '}{conditionCount}{' '}{t('aiDesk.itemForkedFrom')}{shockHour}{t('aiDesk.startingFromHTimeSteps')}</span>
            ) : (
              <span>{t('aiDesk.checkTheHypotheticalConditionsOr')}</span>
            )}
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {hasConditions && (
              <EditorialButton
                variant="ghost"
                size="sm"
                icon={<RotateCcw size={14} />}
                onClick={onResetConditions}
              >{t('aiDesk.clearConditions')}</EditorialButton>
            )}
            <EditorialButton
              variant="secondary"
              size="sm"
              onClick={onSavePrediction}
              disabled={!predictionReady || predictionSaved}
              title={
                !predictionReady
                  ? t('aiDesk.thisDerivationDidNotGenerate')
                  : predictionSaved
                    ? t('common.thisPredictionIsAlreadyIn')
                    : t('aiDesk.recordTheVerifiablePredictionsOf')
              }
            >
              {predictionSaved ? t('common.alreadyIncludedInTheForecast') : t('aiDesk.recordedInForecastReview')}
            </EditorialButton>
            {!predictionReady && (
              <span className="gn-meta text-[var(--ink-subtle)]">{t('aiDesk.noVerifiablePredictionsGenerated')}</span>
            )}
            <div className="w-[280px] max-w-full">
              <GlassSlideToConfirm
                cursorLight={false}
                hint={false}
                size="sm"
                disabled={!hasConditions || running}
                fillClassName="bg-[var(--accent)] text-[var(--surface)]"
                pendingLabel={t('aiDesk.bifurcationDeductionInProgress')}
                successLabel={t('aiDesk.forkDeductionHasBeenStarted')}
                resetAfter={900}
                onConfirm={onFork}
              >{t('aiDesk.slideToConfirmForkAccording')}</GlassSlideToConfirm>
            </div>
          </div>
        </div>

        {error && (
          <p className="gn-meta mt-2 text-[var(--vermilion)]" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
