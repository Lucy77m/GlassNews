import { useMemo, useState } from 'react'
import { Check, Clock3, ExternalLink, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { CapsuleStatus, PredictionCapsule } from '@/contracts/glassnews'
import { formatDateZh, formatRelativeTimeZh, openExternalUrl, statusLabel } from '@/lib/format'
import {
  computeAccuracyStats,
  resolveReviewBucket,
  sortCapsulesByUrgency,
} from '@/lib/review-queue'
import { cn } from '@/lib/utils'
import type { VerificationPayload } from '@/lib/workspace-filters'

type MobileReviewTabProps = {
  capsules: PredictionCapsule[]
  onVerify: (id: string, payload: VerificationPayload) => void
  onSnooze: (id: string, days: number) => void
  onResume: (id: string) => void
  onDelete: (id: string) => void
  onOpenCapturePrediction: () => void
}

type ReviewFilter = 'due' | 'upcoming' | 'snoozed' | 'verified' | 'unclear' | 'all'
type VerifiedOutcome = Exclude<CapsuleStatus, 'pending'>

const FILTER_OPTIONS: Array<{ id: ReviewFilter; label: string }> = [
  { id: 'due', label: '待处理到期' },
  { id: 'upcoming', label: '即将到期' },
  { id: 'snoozed', label: '已延后' },
  { id: 'verified', label: '已核验' },
  { id: 'unclear', label: '无法判断' },
  { id: 'all', label: '全部' },
]

const STATUS_BADGE: Record<CapsuleStatus, string> = {
  pending: 'border-[var(--rule)] bg-[var(--surface-subtle)] text-[var(--ink-muted)]',
  verified_true: 'border-[var(--pine-border)] bg-[var(--pine-soft)] text-[var(--pine)]',
  verified_partial: 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
  verified_reversed:
    'border-[var(--vermilion-border)] bg-[var(--vermilion-soft)] text-[var(--vermilion)]',
  verified_unclear: 'border-[var(--amber-border)] bg-[var(--amber-soft)] text-[var(--amber)]',
}

const VERIFY_OUTCOMES: Array<{ value: VerifiedOutcome; label: string }> = [
  { value: 'verified_true', label: '符合预期' },
  { value: 'verified_partial', label: '部分偏差' },
  { value: 'verified_reversed', label: '未成立' },
  { value: 'verified_unclear', label: '无法判断' },
]

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function MobileReviewTab({
  capsules,
  onVerify,
  onSnooze,
  onResume,
  onDelete,
  onOpenCapturePrediction,
}: MobileReviewTabProps) {
  const [filter, setFilter] = useState<ReviewFilter>('due')
  const [verifyingId, setVerifyingId] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<VerifiedOutcome>('verified_true')
  const [noteDraft, setNoteDraft] = useState('')
  const [urlDraft, setUrlDraft] = useState('')
  const [urlError, setUrlError] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const stats = useMemo(() => computeAccuracyStats(capsules), [capsules])

  const counts = useMemo(() => {
    const map: Record<ReviewFilter, number> = {
      due: 0,
      upcoming: 0,
      snoozed: 0,
      verified: 0,
      unclear: 0,
      all: capsules.length,
    }
    for (const item of capsules) {
      const bucket = resolveReviewBucket(item)
      if (bucket === 'overdue' || bucket === 'due_today') map.due += 1
      else if (bucket === 'upcoming') map.upcoming += 1
      else if (bucket === 'snoozed') map.snoozed += 1
      else if (bucket === 'verified') map.verified += 1
      else if (bucket === 'unclear') map.unclear += 1
    }
    return map
  }, [capsules])

  const visibleCapsules = useMemo(() => {
    const sorted = sortCapsulesByUrgency(capsules)
    if (filter === 'all') return sorted
    return sorted.filter((item) => {
      const bucket = resolveReviewBucket(item)
      if (filter === 'due') return bucket === 'overdue' || bucket === 'due_today'
      return bucket === filter
    })
  }, [capsules, filter])

  const openVerifyForm = (capsuleId: string) => {
    setVerifyingId((prev) => (prev === capsuleId ? null : capsuleId))
    setOutcome('verified_true')
    setNoteDraft('')
    setUrlDraft('')
    setUrlError(null)
  }

  const handleSubmitVerify = (capsuleId: string) => {
    const trimmedUrl = urlDraft.trim()
    if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
      setUrlError('请输入有效的 http:// 或 https:// 证据链接')
      return
    }
    onVerify(capsuleId, {
      status: outcome,
      verificationNote: noteDraft.trim() || '已在手机端完成复盘核验',
      evidenceUrls: trimmedUrl ? [trimmedUrl] : [],
    })
    setVerifyingId(null)
    setNoteDraft('')
    setUrlDraft('')
    setUrlError(null)
  }

  return (
    <div className="space-y-4">
      <section aria-label="预测命中概览" className="gn-mobile-card p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="gn-meta text-[var(--ink-subtle)]">本地预测校准统计</div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="font-editorial gn-view-title font-bold text-[var(--ink)]">
                {stats.hitRatePct !== null ? `${stats.hitRatePct}%` : '—'}
              </span>
              <span className="gn-caption text-[var(--ink-muted)]">综合命中率</span>
            </div>
          </div>

          <EditorialButton
            size="md"
            variant="primary"
            icon={<Plus size={14} />}
            onClick={onOpenCapturePrediction}
            className="gn-mobile-touch"
          >
            记一条预测
          </EditorialButton>
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--rule-subtle)] pt-3 text-center tabular-nums">
          <div>
            <div className="gn-meta text-[var(--ink-subtle)]">待处理到期</div>
            <div className="gn-ui font-semibold text-[var(--amber)]">{counts.due}</div>
          </div>
          <div>
            <div className="gn-meta text-[var(--ink-subtle)]">符合 / 部分</div>
            <div className="gn-ui font-semibold text-[var(--pine)]">
              {stats.trueCount} / {stats.partialCount}
            </div>
          </div>
          <div>
            <div className="gn-meta text-[var(--ink-subtle)]">未成立</div>
            <div className="gn-ui font-semibold text-[var(--vermilion)]">
              {stats.reversedCount}
            </div>
          </div>
        </div>
      </section>

      <div className="gn-mobile-no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
        {FILTER_OPTIONS.map((item) => {
          const active = filter === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={cn(
                'gn-mobile-touch gn-caption shrink-0 rounded-full border px-3.5 font-medium tabular-nums transition-colors',
                active
                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                  : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink-muted)]',
              )}
            >
              {item.label} ({counts[item.id]})
            </button>
          )
        })}
      </div>

      {visibleCapsules.length === 0 ? (
        <div className="gn-mobile-card space-y-2.5 p-6 text-center">
          <p className="gn-ui font-semibold text-[var(--ink)]">当前分组下暂无预测记录</p>
          <p className="gn-caption text-[var(--ink-muted)]">
            可切换上方状态分组，或点击「记一条预测」新增跟踪事项。
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleCapsules.map((capsule) => {
            const bucket = resolveReviewBucket(capsule)
            const isVerifying = verifyingId === capsule.id
            const isDeleting = confirmDeleteId === capsule.id

            return (
              <article key={capsule.id} className="gn-mobile-card space-y-2.5 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={cn(
                      'gn-meta rounded-full border px-2.5 py-0.5 font-medium',
                      STATUS_BADGE[capsule.status],
                    )}
                  >
                    {statusLabel(capsule.status)}
                  </span>

                  <span className="gn-meta text-[var(--ink-subtle)] tabular-nums">
                    {bucket === 'overdue'
                      ? `已逾期 · ${formatDateZh(capsule.dueAt)}`
                      : bucket === 'due_today'
                        ? `今日到期 · ${formatDateZh(capsule.dueAt)}`
                        : bucket === 'snoozed' && capsule.snoozedUntil
                          ? `延后至 ${formatDateZh(capsule.snoozedUntil)}`
                          : `到期 ${formatDateZh(capsule.dueAt)}`}
                  </span>
                </div>

                <div className="gn-meta text-[var(--ink-muted)]">{capsule.clusterHeadline}</div>

                <h3 className="font-editorial gn-ui font-semibold leading-[1.4] text-[var(--ink)]">
                  {capsule.claim}
                </h3>

                <p className="gn-caption text-[var(--ink-muted)]">
                  核验标准：{capsule.checkCriteria}
                </p>

                {capsule.verificationNote && (
                  <div className="rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-2.5">
                    <div className="gn-meta font-semibold text-[var(--ink)]">
                      复盘说明
                      {capsule.verifiedAt ? ` · ${formatRelativeTimeZh(capsule.verifiedAt)}` : ''}
                    </div>
                    <p className="gn-caption mt-1 text-[var(--ink-muted)]">
                      {capsule.verificationNote}
                    </p>
                    {capsule.evidenceUrls?.map((url) => (
                      <button
                        key={url}
                        type="button"
                        onClick={() => void openExternalUrl(url)}
                        className="gn-meta mt-1 inline-flex items-center gap-1 font-medium text-[var(--accent)]"
                      >
                        <span>查看核验证据</span>
                        <ExternalLink size={12} />
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--rule-subtle)] pt-2.5">
                  {capsule.status === 'pending' && (
                    <>
                      <EditorialButton
                        size="sm"
                        variant={isVerifying ? 'primary' : 'secondary'}
                        icon={<Check size={13} />}
                        onClick={() => openVerifyForm(capsule.id)}
                      >
                        {isVerifying ? '收起核验' : '核验结果'}
                      </EditorialButton>

                      {bucket === 'snoozed' ? (
                        <EditorialButton
                          size="sm"
                          variant="ghost"
                          icon={<RotateCcw size={13} />}
                          onClick={() => onResume(capsule.id)}
                        >
                          恢复到期
                        </EditorialButton>
                      ) : (
                        <>
                          <EditorialButton
                            size="sm"
                            variant="ghost"
                            icon={<Clock3 size={13} />}
                            onClick={() => onSnooze(capsule.id, 1)}
                          >
                            延后 1 天
                          </EditorialButton>
                          <EditorialButton
                            size="sm"
                            variant="ghost"
                            onClick={() => onSnooze(capsule.id, 3)}
                          >
                            延后 3 天
                          </EditorialButton>
                        </>
                      )}
                    </>
                  )}

                  {!isDeleting ? (
                    <EditorialButton
                      size="sm"
                      variant="ghost"
                      icon={<Trash2 size={13} />}
                      onClick={() => setConfirmDeleteId(capsule.id)}
                      className="ml-auto text-[var(--ink-subtle)]"
                    >
                      删除
                    </EditorialButton>
                  ) : (
                    <div className="ml-auto flex items-center gap-1.5">
                      <EditorialButton
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          onDelete(capsule.id)
                          setConfirmDeleteId(null)
                        }}
                      >
                        确认删除
                      </EditorialButton>
                      <EditorialButton
                        size="sm"
                        variant="ghost"
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        取消
                      </EditorialButton>
                    </div>
                  )}
                </div>

                {isVerifying && (
                  <div className="space-y-3 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--surface-tint)] p-3">
                    <div className="gn-meta font-semibold text-[var(--ink)]">选择核验结论</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {VERIFY_OUTCOMES.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setOutcome(opt.value)}
                          className={cn(
                            'gn-mobile-touch gn-caption rounded-[var(--r-sm)] border px-2.5 font-medium',
                            outcome === opt.value
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                              : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink-muted)]',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="gn-meta block text-[var(--ink-subtle)]">
                        复盘备注（必填或简述依据）
                      </label>
                      <textarea
                        rows={2}
                        value={noteDraft}
                        onChange={(ev) => setNoteDraft(ev.target.value)}
                        placeholder="写下实际结果、偏差原因或关键触发事实"
                        className="gn-input gn-caption mt-1 w-full py-2"
                      />
                    </div>

                    <div>
                      <label className="gn-meta block text-[var(--ink-subtle)]">
                        证据链接（可选）
                      </label>
                      <input
                        type="url"
                        value={urlDraft}
                        onChange={(ev) => {
                          setUrlDraft(ev.target.value)
                          setUrlError(null)
                        }}
                        placeholder="https://..."
                        className="gn-input gn-meta mt-1 h-10 w-full font-mono"
                      />
                      {urlError && (
                        <div className="gn-meta mt-1 text-[var(--vermilion)]">{urlError}</div>
                      )}
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <EditorialButton
                        size="md"
                        variant="ghost"
                        onClick={() => setVerifyingId(null)}
                      >
                        取消
                      </EditorialButton>
                      <EditorialButton
                        size="md"
                        variant="primary"
                        onClick={() => handleSubmitVerify(capsule.id)}
                      >
                        保存核验结果
                      </EditorialButton>
                    </div>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
