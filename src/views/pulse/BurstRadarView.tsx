import { useEffect, useMemo, useState } from 'react'
import type { BurstRadarItem, BurstRadarSnapshot } from '@/contracts/lifecycle'
import type { TopicCategory } from '@/contracts/glassnews'
import { getPlatformAdapter } from '@/platform'
import { cn } from '@/lib/utils'

type RadarBoardKey = 'surging' | 'new' | 'cross' | 'lag'

const BOARDS: ReadonlyArray<{ key: RadarBoardKey; label: string; hint: string }> = [
  { key: 'surging', label: '排名飙升', hint: '榜单跃升幅度最大的议题' },
  { key: 'new', label: '新上榜首发', hint: '最近首次进入榜单的新议题' },
  { key: 'cross', label: '跨平台扩散最快', hint: '在多个平台快速接力的议题' },
  { key: 'lag', label: '中外首发时差', hint: '中外平台首发传导时差显著的议题' },
]

type BurstRadarViewProps = {
  category?: TopicCategory
  onSelectTopic: (topicId: string) => void
  className?: string
}

export function BurstRadarView({ category = 'all', onSelectTopic, className }: BurstRadarViewProps) {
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
        setError(reason instanceof Error ? reason.message : '读取爆发热力榜失败')
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [category, reloadToken])

  const items: BurstRadarItem[] = useMemo(() => {
    if (!snapshot) return []
    if (board === 'surging') return snapshot.surgingTopics
    if (board === 'new') return snapshot.newlyAppearedTopics
    if (board === 'cross') return snapshot.crossPlatformTopics
    return snapshot.crossRegionLagTopics
  }, [snapshot, board])

  const maxIntensity = useMemo(() => {
    if (!snapshot) return 0
    return snapshot.hourlyMatrix.reduce((max, cell) => Math.max(max, cell.intensity), 0)
  }, [snapshot])

  const activeBoard = BOARDS.find((entry) => entry.key === board) ?? BOARDS[0]

  return (
    <div className={cn('gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-6 py-5 lg:px-10', className)}>
      <div className="mx-auto max-w-[900px]">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--rule)] pb-2">
          <div>
            <h1 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">24h 爆发热力榜</h1>
            <p className="gn-meta mt-1 text-[var(--ink-muted)]">
              零 AI 确定性统计：24 小时分时段首发分布与四类爆发视角，点击条目返回头版精读定位。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setReloadToken((value) => value + 1)}
            className="gn-meta cursor-pointer rounded-[var(--r-sm)] border border-[var(--rule)] px-2.5 py-1 text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            重新计算
          </button>
        </div>

        {loading ? (
          <div className="mt-5 grid grid-cols-12 gap-1.5" aria-busy="true">
            {Array.from({ length: 24 }, (_, index) => (
              <div key={index} className="h-14 animate-pulse rounded-[var(--r-xs)] bg-[var(--surface-tint)]" />
            ))}
          </div>
        ) : error ? (
          <div className="mt-4 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
            <p className="gn-body text-[var(--vermilion)]">{error}</p>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              className="gn-caption mt-2 cursor-pointer text-[var(--accent)] hover:underline"
            >
              重试
            </button>
          </div>
        ) : snapshot ? (
          <>
            <section aria-label="24 小时分时段热力条带" className="mt-4">
              <div className="flex items-center justify-between">
                <h2 className="gn-caption font-semibold text-[var(--ink)]">分时段爆发分布</h2>
                <span className="gn-meta text-[var(--ink-subtle)]">每格 1 小时 · 色深代表首发与新跨平台强度</span>
              </div>
              <div
                className="mt-2 grid gap-1.5"
                style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}
                role="list"
              >
                {snapshot.hourlyMatrix.map((bucket, index) => {
                  const ratio = maxIntensity > 0 ? bucket.intensity / maxIntensity : 0
                  const emphasized = index % 6 === 0 || bucket.intensity === maxIntensity && maxIntensity > 0
                  const title = `${bucket.hourLabel} · 新出现 ${bucket.newCount} · 飙升 ${bucket.surgingCount} · 跨平台 ${bucket.crossPlatformCount}`
                  return (
                    <div
                      key={bucket.hourIso}
                      role="listitem"
                      title={title}
                      className="flex h-14 flex-col items-center justify-end rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-tint)] px-0.5 py-1"
                    >
                      <div
                        className="w-full rounded-[3px]"
                        style={{
                          height: `${Math.max(6, Math.round(ratio * 34))}px`,
                          backgroundColor: bucket.intensity > 0
                            ? `color-mix(in srgb, var(--accent) ${Math.max(14, Math.min(90, bucket.intensity))}%, var(--surface))`
                            : 'var(--rule)',
                        }}
                        aria-hidden
                      />
                      <span className="gn-meta mt-1 text-[12px] tabular-nums text-[var(--ink-subtle)]">
                        {emphasized ? bucket.hourLabel.slice(0, 2) : ''}
                      </span>
                    </div>
                  )
                })}
              </div>
            </section>

            <section aria-label="爆发视角榜单" className="mt-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] pb-2">
                <div className="flex flex-wrap gap-1.5">
                  {BOARDS.map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      aria-pressed={board === entry.key}
                      onClick={() => setBoard(entry.key)}
                      className={cn(
                        'gn-meta cursor-pointer rounded-[var(--r-sm)] border px-2.5 py-1 transition-colors',
                        board === entry.key
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'border-[var(--rule)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                      )}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
                <span className="gn-meta text-[var(--ink-subtle)]">{activeBoard?.hint}</span>
              </div>

              {items.length === 0 ? (
                <p className="gn-body mt-6 text-center text-[var(--ink-muted)]">
                  当前 24 小时时间窗内暂无此类爆发信号，可稍后刷新热点后再查看。
                </p>
              ) : (
                <ol className="mt-2 divide-y divide-[var(--rule)]">
                  {items.map((item, index) => (
                    <li key={item.topicId}>
                      <button
                        type="button"
                        onClick={() => onSelectTopic(item.topicId)}
                        className="flex w-full cursor-pointer items-start gap-3 py-2.5 text-left transition-colors hover:text-[var(--accent)]"
                      >
                        <span className="gn-meta mt-0.5 w-5 shrink-0 text-right tabular-nums text-[var(--ink-subtle)]">
                          {index + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="font-editorial block truncate text-[15px] font-semibold text-[var(--ink)]">
                            {item.headline}
                          </span>
                          <span className="gn-meta mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--ink-subtle)]">
                            <span>热度 {Math.round(item.heatIndex)}</span>
                            <span>· {item.platformCount} 平台 / {item.sourceCount} 源</span>
                            {item.originLabel && <span>· 首发 {item.originLabel}</span>}
                            {item.lifecycleBadges.includes('new') && <span className="text-[var(--accent)]">NEW</span>}
                            {item.maxRankDelta > 0 && (
                              <span className="tabular-nums text-[var(--pine)]">↑{item.maxRankDelta}</span>
                            )}
                            {item.spreadMinutes != null && (
                              <span className="tabular-nums">· 末棒 +{item.spreadMinutes}m</span>
                            )}
                            {item.crossRegionLagMinutes != null && (
                              <span className="tabular-nums">· 中外时差 {item.crossRegionLagMinutes}m</span>
                            )}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  )
}
