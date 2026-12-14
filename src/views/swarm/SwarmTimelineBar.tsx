import { Pause, Play, RotateCcw } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassSlideToConfirm } from '@/components/liquid-glass'
import { cn } from '@/lib/utils'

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
  return (
    <div className="shrink-0 border-t border-[var(--rule)] bg-[var(--surface-tint)]/70 px-7 py-3">
      <div className={cn(compact && 'mx-auto w-full max-w-[960px]')}>
        <div className="flex flex-wrap items-center gap-3">
          <EditorialButton
            variant="secondary"
            size="sm"
            iconOnly
            aria-label={playing ? '暂停时间轴播放' : '自动播放 72 小时演化'}
            icon={playing ? <Pause size={14} /> : <Play size={14} />}
            onClick={onTogglePlay}
          />

          <div className="gn-ui w-[72px] shrink-0 font-semibold text-[var(--ink)] tabular-nums">
            +{currentHour}h
          </div>

          <input
            type="range"
            aria-label="推演时间轴"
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
            aria-label="时间节点快捷切换"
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
          <div className="gn-meta min-w-0 flex-1 text-[var(--ink-subtle)]">
            {hasConditions ? (
              <span className="text-[var(--accent)]">
                待分叉条件 {conditionCount} 项 · 分叉自 +{shockHour}h 起，早于该时刻的时间步继承基准结果
              </span>
            ) : (
              <span>
                勾选右栏假设条件或补充突发事件即可发起分叉；分叉复用基准群体底座，只对生效时刻之后的时间步计费。
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {hasConditions && (
              <EditorialButton
                variant="ghost"
                size="sm"
                icon={<RotateCcw size={12} />}
                onClick={onResetConditions}
              >
                清空条件
              </EditorialButton>
            )}
            <EditorialButton
              variant="secondary"
              size="sm"
              onClick={onSavePrediction}
              disabled={!predictionReady || predictionSaved}
              title={
                !predictionReady
                  ? '本次推演未生成可核验预测（总评可能已降级或推演未完成），无法记入预测复盘'
                  : predictionSaved
                    ? '该预测已在预测复盘中，无需重复记录'
                    : '把本次推演的可核验预测记入预测复盘'
              }
            >
              {predictionSaved ? '已记入预测复盘' : '记入预测复盘'}
            </EditorialButton>
            {!predictionReady && (
              <span className="gn-meta text-[var(--ink-subtle)]">未生成可核验预测</span>
            )}
            <div className="w-[280px] max-w-full">
              <GlassSlideToConfirm
                cursorLight={false}
                hint={false}
                size="sm"
                disabled={!hasConditions || running}
                fillClassName="bg-[var(--accent)] text-[var(--surface)]"
                pendingLabel="分叉推演中…"
                successLabel="分叉推演已启动"
                resetAfter={900}
                onConfirm={onFork}
              >
                滑动确认 · 按新条件分叉
              </GlassSlideToConfirm>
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
