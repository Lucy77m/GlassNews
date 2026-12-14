import { useEffect, useMemo, useState } from 'react'
import {
  AlertCircle,
  BellOff,
  CalendarClock,
  Clock,
  ExternalLink,
  FileText,
  PauseCircle,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { RailColumn } from '@/components/common/RailColumn'
import { GlassButton, GlassCounter, GlassTabs } from '@/components/liquid-glass'
import { SplitWorkspace } from '@/components/shell/SplitWorkspace'
import type { CapsuleStatus, PredictionCapsule } from '@/contracts/glassnews'
import { buildCapsuleMarkdown } from '@/lib/export-markdown'
import { formatDateZh, formatRelativeTimeZh, openExternalUrl, statusLabel } from '@/lib/format'
import {
  computeAccuracyStats,
  computeModelAccuracyStats,
  resolveReviewBucket,
  sortCapsulesByUrgency,
} from '@/lib/review-queue'
import type { VerificationPayload } from '@/lib/workspace-filters'
import { cn } from '@/lib/utils'
import { CalibrationDiagram } from './CalibrationDiagram'

export type LedgerQueueFilter = 'all' | 'due_today' | 'upcoming' | 'snoozed' | 'verified' | 'invalid_date'
type VerifiedSubFilter =
  | 'all'
  | 'verified_true'
  | 'verified_partial'
  | 'verified_reversed'
  | 'verified_unclear'
type VerifiedOutcome = Exclude<CapsuleStatus, 'pending'>

type LedgerViewProps = {
  capsules: PredictionCapsule[]
  domainLabel?: string
  rightRailCollapsed?: boolean
  initialQueueFilter?: LedgerQueueFilter
  queueFilterToken?: number
  showDueBanner: boolean
  onMuteReminders7d: () => void
  onResetDomain: () => void
  onVerify: (id: string, payload: VerificationPayload) => void
  onSnooze: (id: string, days: number) => void
  onResumeSnooze: (id: string) => void
  onDelete: (id: string) => void
  onCorrectDueDate: (id: string, dueAt: string) => void
  onToast: (message: string) => void
}

const QUEUE_FILTERS: Array<{ id: LedgerQueueFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'due_today', label: '今日到期' },
  { id: 'upcoming', label: '待验证' },
  { id: 'snoozed', label: '已延后' },
  { id: 'verified', label: '已核验' },
  { id: 'invalid_date', label: '日期异常' },
]

const VERIFIED_SUB_FILTERS: Array<{ id: VerifiedSubFilter; label: string }> = [
  { id: 'all', label: '全部已核验' },
  { id: 'verified_true', label: '符合预期' },
  { id: 'verified_partial', label: '部分偏差' },
  { id: 'verified_reversed', label: '未成立' },
  { id: 'verified_unclear', label: '无法判断' },
]

const VERIFY_OUTCOMES: Array<{ value: VerifiedOutcome; glyph: string; label: string }> = [
  { value: 'verified_true', glyph: '✓', label: '符合预期' },
  { value: 'verified_partial', glyph: '~', label: '部分偏差' },
  { value: 'verified_reversed', glyph: '✕', label: '未成立' },
  { value: 'verified_unclear', glyph: '?', label: '无法判断' },
]

const STATUS_BADGE_STYLE: Record<
  CapsuleStatus,
  { glyph: string; pillClass: string }
> = {
  verified_true: {
    glyph: '✓',
    pillClass:
      'border-[var(--pine-border)] bg-[var(--pine-soft)] text-[var(--pine)]',
  },
  verified_partial: {
    glyph: '~',
    pillClass:
      'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
  },
  verified_reversed: {
    glyph: '✕',
    pillClass:
      'border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
  },
  verified_unclear: {
    glyph: '?',
    pillClass:
      'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
  },
  pending: {
    glyph: '•',
    pillClass:
      'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
  },
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function formatMonthDayZh(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}/${d.getDate()}`
}

export function LedgerView({
  capsules,
  domainLabel,
  rightRailCollapsed = false,
  initialQueueFilter = 'all',
  queueFilterToken = 0,
  showDueBanner,
  onMuteReminders7d,
  onResetDomain,
  onVerify,
  onSnooze,
  onResumeSnooze,
  onDelete,
  onCorrectDueDate,
  onToast,
}: LedgerViewProps) {
  const [queueFilter, setQueueFilter] = useState<LedgerQueueFilter>(initialQueueFilter)
  const [verifiedSubFilter, setVerifiedSubFilter] = useState<VerifiedSubFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(capsules[0]?.id ?? null)
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [verifyStatus, setVerifyStatus] = useState<VerifiedOutcome>('verified_true')
  const [verifyNote, setVerifyNote] = useState('')
  const [verifyUrlsRaw, setVerifyUrlsRaw] = useState('')
  const [verifyMissedRaw, setVerifyMissedRaw] = useState('')
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  useEffect(() => {
    if (queueFilterToken > 0) {
      setQueueFilter(initialQueueFilter)
      setVerifiedSubFilter('all')
    }
  }, [initialQueueFilter, queueFilterToken])

  useEffect(() => {
    setCorrectedDueAt('')
    setVerifyOpen(false)
    setVerifyError(null)
    setConfirmDeleteId(null)
  }, [selectedId])

  const [now, setNow] = useState(() => new Date())
  const [correctedDueAt, setCorrectedDueAt] = useState('')
  useEffect(() => {
    const refresh = () => setNow(new Date())
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])

  const sortedCapsules = useMemo(
    () => sortCapsulesByUrgency(capsules, now),
    [capsules, now],
  )

  const bucketCounts = useMemo(() => {
    let overdue = 0
    let dueToday = 0
    let upcoming = 0
    let snoozed = 0
    let verified = 0
    let invalidDate = 0
    for (const item of sortedCapsules) {
      const b = resolveReviewBucket(item, now)
      if (b === 'overdue') overdue += 1
      else if (b === 'due_today') dueToday += 1
      else if (b === 'upcoming') upcoming += 1
      else if (b === 'snoozed') snoozed += 1
      else if (b === 'invalid_date') invalidDate += 1
      else verified += 1
    }
    return {
      all: sortedCapsules.length,
      overdue,
      dueToday,
      dueCombined: overdue + dueToday,
      upcoming,
      snoozed,
      verified,
      invalidDate,
    }
  }, [sortedCapsules, now])

  const filtered = useMemo(() => {
    return sortedCapsules.filter((item) => {
      const bucket = resolveReviewBucket(item, now)
      if (queueFilter === 'all') return true
      if (queueFilter === 'due_today') {
        return bucket === 'overdue' || bucket === 'due_today'
      }
      if (queueFilter === 'upcoming') return bucket === 'upcoming'
      if (queueFilter === 'snoozed') return bucket === 'snoozed'
      if (queueFilter === 'invalid_date') return bucket === 'invalid_date'
      const isVerified = bucket === 'verified' || bucket === 'unclear'
      if (!isVerified) return false
      return verifiedSubFilter === 'all' || item.status === verifiedSubFilter
    })
  }, [sortedCapsules, queueFilter, verifiedSubFilter, now])

  useEffect(() => {
    if (filtered.length === 0) {
      if (selectedId !== null) setSelectedId(null)
    } else if (!selectedId || !filtered.some((c) => c.id === selectedId)) {
      setSelectedId(filtered[0].id)
    }
  }, [filtered, selectedId])

  const accuracyStats = useMemo(() => computeAccuracyStats(capsules), [capsules])
  const modelStats = useMemo(() => computeModelAccuracyStats(capsules), [capsules])

  const pendingTotal = bucketCounts.dueCombined + bucketCounts.upcoming + bucketCounts.snoozed
  const verifiedTotal = bucketCounts.verified

  const selected = selectedId ? filtered.find((c) => c.id === selectedId) ?? null : null
  const selectedOrdinal = selected ? capsules.findIndex((c) => c.id === selected.id) + 1 : 0
  const selectedBucket = selected ? resolveReviewBucket(selected, now) : null

  const openVerifyForm = (capsule: PredictionCapsule) => {
    setConfirmDeleteId(null)
    setVerifyError(null)
    setVerifyStatus(
      capsule.status === 'pending' ? 'verified_true' : capsule.status,
    )
    setVerifyNote(capsule.verificationNote ?? '')
    setVerifyUrlsRaw((capsule.evidenceUrls ?? []).join('\n'))
    setVerifyMissedRaw((capsule.missedVariables ?? []).join('、'))
    setVerifyOpen(true)
  }

  const submitVerifyForm = () => {
    if (!selected) return
    const note = verifyNote.trim()
    if (!note) {
      setVerifyError('请填写复盘说明，记录支持该判断的事实依据')
      return
    }
    // URLs may legitimately contain commas (query params) — split on newlines
    // only, then dedupe. Splitting on commas corrupted valid evidence links.
    const rawLines = Array.from(
      new Set(
        verifyUrlsRaw
          .split(/[\r\n]+/)
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    )
    const invalidUrl = rawLines.find((u) => !isValidHttpUrl(u))
    if (invalidUrl) {
      setVerifyError(`参考证据链接格式无效：${invalidUrl}（需以 http:// 或 https:// 开头）`)
      return
    }
    const missedVariables = verifyMissedRaw
      .split(/[\r\n,，、]+/)
      .map((s) => s.trim())
      .filter(Boolean)

    onVerify(selected.id, {
      status: verifyStatus,
      verificationNote: note,
      evidenceUrls: rawLines,
      missedVariables,
    })
    setVerifyOpen(false)
    setVerifyError(null)
  }

  const exportSingleCapsule = async (capsule: PredictionCapsule) => {
    const md = buildCapsuleMarkdown(capsule)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(md)
      onToast('已复制该预测记录的 Markdown 文稿')
    } catch {
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `glassnews-forecast-${capsule.id.replace(/[^\p{L}\p{N}_-]/gu, '-')}.md`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      onToast('已发起该预测记录 .md 文件下载')
    }
  }

  const filterOptions = useMemo(
    () =>
      QUEUE_FILTERS.map((item) => {
        const count = item.id === 'invalid_date' ? bucketCounts.invalidDate :
          item.id === 'all'
            ? bucketCounts.all
            : item.id === 'due_today'
              ? bucketCounts.dueCombined
              : item.id === 'upcoming'
                ? bucketCounts.upcoming
                : item.id === 'snoozed'
                  ? bucketCounts.snoozed
                  : bucketCounts.verified
        return { value: item.id, label: `${item.label} (${count})` }
      }),
    [bucketCounts],
  )

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--canvas)]">
      {selected?.id && selectedBucket === 'invalid_date' && <div role="alert" className="gn-caption flex flex-wrap items-center gap-2 bg-[var(--amber-soft)] px-5 py-2">
        <label htmlFor="ledger-correct-date">原到期时间无法解析，请修正</label>
        <input id="ledger-correct-date" type="datetime-local" className="gn-input px-2 py-1" value={correctedDueAt} onChange={(event) => setCorrectedDueAt(event.target.value)} />
        <EditorialButton
          variant="primary"
          size="sm"
          disabled={!Number.isFinite(Date.parse(correctedDueAt))}
          onClick={() => {
            onCorrectDueDate(selected.id, new Date(correctedDueAt).toISOString())
            setCorrectedDueAt('')
          }}
        >
          保存日期
        </EditorialButton>
      </div>}
      <h1 className="sr-only">预测复盘</h1>

      <SplitWorkspace railPosition="right"
        className="min-h-0 flex-1"
        collapsed={rightRailCollapsed}
        topLeft={
          <section
            aria-label="预测复盘统计与模型对比"
            className="gn-sheet grid grid-cols-1 divide-y divide-[var(--rule)] md:grid-cols-2 md:divide-x md:divide-y-0"
          >
            <div className="flex flex-col justify-between px-6 py-3.5">
              <h2 className="gn-meta font-semibold text-[var(--ink)]">历史预测统计</h2>
              <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 tabular-nums">
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">记录总数</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={capsules.length} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta flex items-center gap-1.5 text-[var(--ink-subtle)]">
                    <span>待验证</span>
                    {bucketCounts.dueCombined > 0 && (
                      <span className="rounded-[var(--r-xs)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold text-[var(--amber)]">
                        {bucketCounts.dueCombined} 到期
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={pendingTotal} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">已核验</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--ink)]">
                    <GlassCounter value={verifiedTotal} follow />
                  </div>
                </div>
                <div>
                  <div className="gn-meta text-[var(--ink-subtle)]">综合准确率</div>
                  <div className="mt-0.5 text-[22px] font-bold leading-tight tracking-[-0.02em] text-[var(--accent)]">
                    {accuracyStats.hitRatePct !== null ? (
                      <>
                        <GlassCounter value={accuracyStats.hitRatePct} follow />%
                      </>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
              </div>
              <div className="gn-meta mt-2 text-[var(--ink-subtle)] tabular-nums">
                符合预期计 100%，部分偏差折算 50% · 可计分 {accuracyStats.scorableCount} 条 · 无法判断{' '}
                {accuracyStats.unclearCount} 条（不计入分母）
              </div>
            </div>

            <CalibrationDiagram capsules={capsules} />
          </section>
        }
        topRight={
          <div className="gn-panel h-full px-5 py-3.5">
            <div className="gn-meta flex items-center justify-between gap-2">
              <h2 className="font-semibold text-[var(--ink)]">各模型准确率</h2>
              <span className="text-[var(--ink-subtle)] tabular-nums">
                不含无法判断
              </span>
            </div>
            {modelStats.length === 0 ? (
              <p className="gn-caption mt-3 text-[var(--ink-subtle)]">暂无模型对比记录。</p>
            ) : (
              <div className="mt-2.5 space-y-2">
                {modelStats.map((row) => (
                  <div key={row.modelUsed} className="gn-caption tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[var(--ink)]">
                        {row.modelUsed}
                      </span>
                      <span className="shrink-0 text-[var(--ink-muted)]">
                        {row.hitRatePct !== null
                          ? `${row.hitRatePct}%（可计分 ${row.scorableCount} 条）`
                          : '待核验'}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[var(--track-well)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                        style={{ width: `${row.hitRatePct ?? 0}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        }
        middleBand={
          showDueBanner && bucketCounts.dueCombined > 0 ? (
            <div className="shrink-0 px-2.5 pb-1.5">
              <div
                role="region"
                aria-label="到期预测本地提醒"
                className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--r-sm)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-4 py-2"
              >
                <div className="gn-caption flex items-center gap-2 font-medium text-[var(--ink)] tabular-nums">
                  <Clock size={14} className="shrink-0 text-[var(--amber)]" aria-hidden />
                  <span>
                    今日有 <strong>{bucketCounts.dueCombined}</strong> 条预测到期
                    {bucketCounts.overdue > 0 ? `（含 ${bucketCounts.overdue} 条已逾期）` : ''}
                    ，可点击右侧按钮集中核验。
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <EditorialButton
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQueueFilter('due_today')
                      setVerifiedSubFilter('all')
                    }}
                  >
                    只看今日到期
                  </EditorialButton>
                  <EditorialButton
                    variant="ghost"
                    size="sm"
                    icon={<BellOff size={12} />}
                    onClick={onMuteReminders7d}
                  >
                    暂停提醒 7 天
                  </EditorialButton>
                </div>
              </div>
            </div>
          ) : null
        }
        main={
          <section
            aria-label="预测记录列表"
            className="gn-sheet flex h-full flex-col overflow-hidden"
          >
            <div className="shrink-0 border-b border-[var(--rule)] px-5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 overflow-x-auto">
                  <GlassTabs
                    aria-label="预测队列筛选"
                    size="sm"
                    value={queueFilter}
                    onValueChange={(next) => {
                      setQueueFilter(next)
                      if (next !== 'verified') setVerifiedSubFilter('all')
                    }}
                    options={filterOptions}
                    className="bg-[var(--segment-track)]"
                    highlightClassName="bg-[var(--surface)] shadow-[var(--segment-shadow)]"
                  />
                </div>
                {domainLabel && (
                  <EditorialButton variant="secondary" size="sm" onClick={onResetDomain}>
                    显示全部领域
                  </EditorialButton>
                )}
              </div>

              {queueFilter === 'verified' && (
                <div
                  role="group"
                  aria-label="已核验状态细分"
                  className="mt-2 flex flex-wrap items-center gap-1 border-t border-[var(--rule-subtle)] pt-2"
                >
                  {VERIFIED_SUB_FILTERS.map((sub) => {
                    const activeSub = verifiedSubFilter === sub.id
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        aria-pressed={activeSub}
                        onClick={() => setVerifiedSubFilter(sub.id)}
                        className={cn(
                          'gn-meta cursor-pointer rounded-[6px] border px-2 py-0.5 font-medium transition-colors',
                          activeSub
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                            : 'border-[var(--rule)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                        )}
                      >
                        {sub.label}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="gn-scroll-fade min-h-0 flex-1 space-y-1 overflow-y-auto p-3 pb-6">
              {filtered.length === 0 ? (
                <div className="flex h-full min-h-[180px] flex-col items-center justify-center px-6 text-center">
                  <p className="gn-body text-[var(--ink-muted)]">
                    {domainLabel
                      ? `「${domainLabel}」下暂无符合条件的预测记录。`
                      : '当前队列下暂无预测记录。'}
                  </p>
                  {queueFilter !== 'all' ? (
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      onClick={() => {
                        setQueueFilter('all')
                        setVerifiedSubFilter('all')
                      }}
                    >
                      查看全部预测记录
                    </EditorialButton>
                  ) : domainLabel ? (
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      className="mt-3"
                      onClick={onResetDomain}
                    >
                      返回全部领域
                    </EditorialButton>
                  ) : null}
                </div>
              ) : (
                filtered.map((cap) => {
                  const active = selected?.id === cap.id
                  const ordinal = capsules.findIndex((c) => c.id === cap.id) + 1
                  const bucket = resolveReviewBucket(cap, now)

                  return (
                    <button
                      key={cap.id}
                      type="button"
                      onClick={() => setSelectedId(cap.id)}
                      className={cn(
                        'gn-row-py relative block w-full cursor-pointer rounded-[var(--r-md)] border px-5 text-left transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.995]',
                        active
                          ? 'border-[var(--rule-strong)] bg-[var(--paper)] shadow-[var(--shadow-card)]'
                          : 'border-transparent bg-transparent hover:border-[var(--rule)] hover:bg-[var(--paper)]/70',
                      )}
                    >
                      <div className="gn-meta flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'font-semibold tabular-nums',
                              active ? 'text-[var(--accent)]' : 'text-[var(--ink-subtle)]',
                            )}
                          >
                            #{String(ordinal).padStart(2, '0')}
                          </span>
                          <StatusBadge status={cap.status} />
                          <QueueUrgencyPill bucket={bucket} snoozedUntil={cap.snoozedUntil} />
                          <span className="text-[var(--ink-muted)]">
                            {cap.originMode === 'swarm' ? '趋势推演' : '多方研判'}
                          </span>
                          {cap.modelUsed && (
                            <>
                              <span className="text-[var(--ink-subtle)]">·</span>
                              <span className="text-[var(--ink-subtle)]">{cap.modelUsed}</span>
                            </>
                          )}
                        </div>
                        <span className="text-[var(--ink-subtle)] tabular-nums">
                          {cap.confidenceLabel} · {formatRelativeTimeZh(cap.createdAt)}
                        </span>
                      </div>

                      <p className="gn-prose mt-1.5 font-medium text-[var(--ink)]">
                        {cap.claim}
                      </p>

                      <div className="gn-caption mt-1 flex flex-wrap items-center justify-between gap-2 text-[var(--ink-subtle)] tabular-nums">
                        <span className="truncate">关联议题：{cap.clusterHeadline}</span>
                        <span className="shrink-0">到期：{formatDateZh(cap.dueAt)}</span>
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </section>
        }
        rail={
          <RailColumn
            ariaLabel="预测复盘详情"
            header={
              selected ? (
                <div className="flex w-full items-center justify-between gap-2">
                  <h2 className="gn-ui font-semibold text-[var(--ink)] tabular-nums">
                    预测记录 #{String(selectedOrdinal).padStart(2, '0')}
                  </h2>
                  <div className="flex items-center gap-1.5">
                    {selectedBucket && (
                      <QueueUrgencyPill
                        bucket={selectedBucket}
                        snoozedUntil={selected.snoozedUntil}
                      />
                    )}
                    <StatusBadge status={selected.status} />
                  </div>
                </div>
              ) : undefined
            }
            footer={
              selected && !verifyOpen ? (
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  {confirmDeleteId === selected.id ? (
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="gn-meta text-[var(--vermilion)]">
                        确认删除记录 #{String(selectedOrdinal).padStart(2, '0')}？
                      </span>
                      <div className="flex items-center gap-2">
                        <EditorialButton
                          variant="ghost"
                          size="sm"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </EditorialButton>
                        <EditorialButton
                          variant="danger"
                          size="sm"
                          onClick={() => {
                            setConfirmDeleteId(null)
                            onDelete(selected.id)
                          }}
                        >
                          确认删除
                        </EditorialButton>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <EditorialButton
                          variant="secondary"
                          size="md"
                          icon={<FileText size={14} />}
                          onClick={() => void exportSingleCapsule(selected)}
                        >
                          导出 (.md)
                        </EditorialButton>
                        <EditorialButton
                          variant="danger"
                          size="md"
                          aria-label="删除预测记录"
                          icon={<Trash2 size={13} />}
                          onClick={() => setConfirmDeleteId(selected.id)}
                        >
                          删除
                        </EditorialButton>
                      </div>

                      {selected.status === 'pending' ? (
                        <GlassButton
                          size="sm"
                          material="tinted"
                          pull={false}
                          onClick={() => openVerifyForm(selected)}
                          className="bg-[var(--accent)] text-[var(--surface)]"
                        >
                          核验结果
                        </GlassButton>
                      ) : (
                        <EditorialButton
                          variant="secondary"
                          size="md"
                          onClick={() => openVerifyForm(selected)}
                        >
                          修改核验
                        </EditorialButton>
                      )}
                    </>
                  )}
                </div>
              ) : undefined
            }
          >
            {!selected ? (
              <div className="flex h-full min-h-[200px] items-center justify-center px-8 text-center gn-ui leading-[1.65] text-[var(--ink-subtle)]">
                选择左侧任意一条预测记录，查看核验标准、所用模型与复盘结果。
              </div>
            ) : (
              <div className="space-y-3">
                {verifyOpen && (
                  <div className="gn-panel border-[var(--accent-border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-card)]">
                    <div className="flex items-center justify-between">
                      <h3 className="gn-ui font-semibold text-[var(--ink)]">录入核验结论</h3>
                      <EditorialButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setVerifyOpen(false)
                          setVerifyError(null)
                        }}
                      >
                        取消
                      </EditorialButton>
                    </div>

                    <div className="mt-3 space-y-3">
                      <div>
                        <div className="gn-meta mb-1.5 font-medium text-[var(--ink-muted)]">
                          实际走向判定（必选）
                        </div>
                        <div
                          role="radiogroup"
                          aria-label="实际走向判定"
                          className="grid grid-cols-2 gap-1.5"
                        >
                          {VERIFY_OUTCOMES.map((opt, index) => {
                            const active = verifyStatus === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                tabIndex={active ? 0 : -1}
                                onKeyDown={(event) => {
                                  if (event.nativeEvent.isComposing || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
                                  event.preventDefault()
                                  const delta = ['ArrowRight', 'ArrowDown'].includes(event.key) ? 1 : -1
                                  const next = event.key === 'Home' ? 0 : event.key === 'End' ? VERIFY_OUTCOMES.length - 1 : (index + delta + VERIFY_OUTCOMES.length) % VERIFY_OUTCOMES.length
                                  setVerifyStatus(VERIFY_OUTCOMES[next].value)
                                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus()
                                }}
                                onClick={() => setVerifyStatus(opt.value)}
                                className={cn(
                                  'gn-caption flex cursor-pointer items-center justify-center gap-1.5 rounded-[var(--r-sm)] border px-2.5 py-1.5 font-medium transition-colors',
                                  active
                                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                    : 'border-[var(--rule)] bg-[var(--paper)] text-[var(--ink-muted)] hover:text-[var(--ink)]',
                                )}
                              >
                                <span aria-hidden>{opt.glyph}</span>
                                <span>{opt.label}</span>
                              </button>
                            )
                          })}
                        </div>
                        {verifyStatus === 'verified_unclear' && (
                          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">
                            「无法判断」将独立归档，不计入准确率与校准图分母。
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="verify-note-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >
                          复盘说明（必填）
                        </label>
                        <textarea
                          id="verify-note-input"
                          rows={3}
                          value={verifyNote}
                          onChange={(e) => {
                            setVerifyNote(e.target.value)
                            if (verifyError) setVerifyError(null)
                          }}
                          placeholder="写明公开事实与原预测是否一致、节奏偏差或无法判断的原因…"
                          className="gn-input gn-caption w-full resize-y py-2 leading-[1.55]"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="verify-urls-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >
                          参考证据链接（选填，每行一条）
                        </label>
                        <textarea
                          id="verify-urls-input"
                          rows={2}
                          value={verifyUrlsRaw}
                          onChange={(e) => {
                            setVerifyUrlsRaw(e.target.value)
                            if (verifyError) setVerifyError(null)
                          }}
                          placeholder="https://..."
                          className="gn-input gn-meta w-full resize-y py-1.5 font-mono"
                        />
                        {!verifyUrlsRaw.trim() && (
                          <p className="gn-meta mt-1 text-[var(--ink-subtle)]">
                            建议补充公开来源链接，方便日后回看追溯。
                          </p>
                        )}
                      </div>

                      <div>
                        <label
                          htmlFor="verify-missed-input"
                          className="gn-meta mb-1 block font-medium text-[var(--ink-muted)]"
                        >
                          未考虑到的因素（选填，逗号或顿号分隔）
                        </label>
                        <input
                          id="verify-missed-input"
                          type="text"
                          value={verifyMissedRaw}
                          onChange={(e) => setVerifyMissedRaw(e.target.value)}
                          placeholder="例如：海外渠道提前披露、新规落地节奏"
                          className="gn-input gn-meta h-8 w-full"
                        />
                      </div>

                      {verifyError && (
                        <div role="alert" className="gn-meta rounded-[var(--r-xs)] bg-[var(--vermilion-soft)] px-2.5 py-1.5 text-[var(--vermilion)]">
                          {verifyError}
                        </div>
                      )}

                      <div className="flex justify-end gap-2 pt-1">
                        <EditorialButton
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            setVerifyOpen(false)
                            setVerifyError(null)
                          }}
                        >
                          取消
                        </EditorialButton>
                        <EditorialButton
                          variant="primary"
                          size="sm"
                          onClick={submitVerifyForm}
                        >
                          提交核验
                        </EditorialButton>
                      </div>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-[var(--rule)]">
                  <section className="py-3.5 first:pt-1">
                    <div className="gn-meta font-medium text-[var(--ink-subtle)]">预测内容</div>
                    <p className="gn-lead mt-1.5 font-semibold text-[var(--ink)]">
                      {selected.claim}
                    </p>
                  </section>

                  <section className="py-3.5">
                    <div className="gn-meta font-medium text-[var(--ink-subtle)]">核验标准</div>
                    <p className="gn-ui mt-1.5 leading-[1.6] text-[var(--ink-muted)]">
                      {selected.checkCriteria}
                    </p>
                  </section>

                  <section className="gn-caption grid grid-cols-2 gap-3 py-3.5 tabular-nums">
                    <div>
                      <div className="text-[var(--ink-subtle)]">使用模型</div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {selected.modelUsed ?? '本地工作台'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-subtle)]">置信评估</div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {selected.confidenceLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-subtle)]">到期时间</div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {formatDateZh(selected.dueAt)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[var(--ink-subtle)]">
                        {selected.snoozedUntil
                          ? '已延后至'
                          : selected.verifiedAt
                            ? '核验时间'
                            : '创建于'}
                      </div>
                      <div className="mt-1 font-medium text-[var(--ink)]">
                        {selected.snoozedUntil
                          ? formatDateZh(selected.snoozedUntil)
                          : selected.verifiedAt
                            ? formatDateZh(selected.verifiedAt)
                            : formatRelativeTimeZh(selected.createdAt)}
                      </div>
                    </div>
                  </section>

                  {selected.status === 'pending' && !verifyOpen && (
                    <section className="py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="gn-meta flex items-center gap-1.5 font-medium text-[var(--ink-muted)]">
                          <CalendarClock size={13} aria-hidden />
                          <span>延后复盘</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[1, 3, 7].map((days) => (
                            <EditorialButton
                              key={days}
                              variant="secondary"
                              size="sm"
                              onClick={() => onSnooze(selected.id, days)}
                            >
                              延后 {days} 天
                            </EditorialButton>
                          ))}
                          {selectedBucket === 'snoozed' && (
                            <EditorialButton
                              variant="primary"
                              size="sm"
                              icon={<RotateCcw size={12} />}
                              onClick={() => onResumeSnooze(selected.id)}
                            >
                              恢复队列
                            </EditorialButton>
                          )}
                        </div>
                      </div>
                    </section>
                  )}

                  {selected.verificationNote && (
                    <section className="py-3.5">
                      <div className="gn-meta font-medium text-[var(--ink-subtle)]">复盘结果</div>
                      <p className="gn-prose mt-1.5 text-[var(--ink)]">
                        {selected.verificationNote}
                      </p>
                    </section>
                  )}

                  {selected.missedVariables && selected.missedVariables.length > 0 && (
                    <section className="py-3.5">
                      <div className="gn-meta font-medium text-[var(--vermilion)]">
                        未考虑到的因素
                      </div>
                      <ul className="gn-caption mt-1.5 space-y-1 text-[var(--ink-muted)]">
                        {selected.missedVariables.map((item) => (
                          <li key={item}>• {item}</li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {selected.evidenceUrls && selected.evidenceUrls.length > 0 && (
                    <section className="py-3.5">
                      <div className="gn-meta font-medium text-[var(--ink-subtle)]">参考证据</div>
                      <div className="mt-1.5 space-y-1">
                        {selected.evidenceUrls.map((url) => (
                          <button
                            key={url}
                            type="button"
                            onClick={() => void openExternalUrl(url)}
                            className="gn-caption flex min-h-6 cursor-pointer items-center gap-1.5 text-[var(--accent)] hover:underline"
                          >
                            <span className="truncate">{url}</span>
                            <ExternalLink size={12} />
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            )}
          </RailColumn>
        }
      />
    </div>
  )
}

function StatusBadge({ status }: { status: CapsuleStatus }) {
  const style = STATUS_BADGE_STYLE[status]
  return (
    <span
      className={cn(
        'gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border px-1.5 py-0.5 font-medium leading-none',
        style.pillClass,
      )}
    >
      <span aria-hidden>{style.glyph}</span>
      <span>{statusLabel(status)}</span>
    </span>
  )
}

function QueueUrgencyPill({
  bucket,
  snoozedUntil,
}: {
  bucket: ReturnType<typeof resolveReviewBucket>
  snoozedUntil?: string
}) {
  if (bucket === 'invalid_date') return <span className="gn-meta text-[var(--vermilion)]">日期异常</span>
  if (bucket === 'overdue') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] px-1.5 py-0.5 font-semibold leading-none text-[var(--vermilion)]">
        <AlertCircle size={10} aria-hidden />
        <span>已逾期</span>
      </span>
    )
  }
  if (bucket === 'due_today') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--amber-border)] bg-[var(--amber-soft)] px-1.5 py-0.5 font-semibold leading-none text-[var(--amber)]">
        <Clock size={10} aria-hidden />
        <span>今日到期</span>
      </span>
    )
  }
  if (bucket === 'snoozed') {
    return (
      <span className="gn-meta inline-flex shrink-0 items-center gap-1 rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface-subtle)] px-1.5 py-0.5 font-medium leading-none text-[var(--ink-muted)] tabular-nums">
        <PauseCircle size={10} aria-hidden />
        <span>已延后{snoozedUntil ? `至 ${formatMonthDayZh(snoozedUntil)}` : ''}</span>
      </span>
    )
  }
  return null
}
