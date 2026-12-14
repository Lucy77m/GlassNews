import { useEffect, useState, type FormEvent } from 'react'
import { BookmarkPlus, FilePlus2, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { TopicCluster, TopicDomainTheme } from '@/contracts/glassnews'
import type { ReviewDuePresetId } from '@/lib/review-queue'
import { cn } from '@/lib/utils'
import { DOMAIN_LABELS } from '@/lib/workspace-filters'
import type { CapturePredictionInput, CaptureSourceInput } from '../lib/mobile-actions'

type MobileQuickCaptureSheetProps = {
  open: boolean
  initialMode: 'source' | 'prediction'
  clusters: TopicCluster[]
  defaultClusterId: string
  onClose: () => void
  onSubmitSource: (input: CaptureSourceInput) => void
  onSubmitPrediction: (input: CapturePredictionInput) => void
}

const DUE_PRESETS: Array<{ id: Exclude<ReviewDuePresetId, 'custom'>; label: string }> = [
  { id: '24h', label: '24 小时' },
  { id: '72h', label: '72 小时' },
  { id: '7d', label: '7 天' },
  { id: '30d', label: '30 天' },
]

const DOMAIN_CHOICES: TopicDomainTheme[] = ['ai', 'finance', 'governance', 'creator']

function isValidOptionalUrl(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return true
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function MobileQuickCaptureSheet({
  open,
  initialMode,
  clusters,
  defaultClusterId,
  onClose,
  onSubmitSource,
  onSubmitPrediction,
}: MobileQuickCaptureSheetProps) {
  const [mode, setMode] = useState<'source' | 'prediction'>(initialMode)
  const [clusterId, setClusterId] = useState(defaultClusterId || clusters[0]?.id || '__new__')
  const [newTopicHeadline, setNewTopicHeadline] = useState('')
  const [domainTheme, setDomainTheme] = useState<TopicDomainTheme>('ai')

  const [sourceTitle, setSourceTitle] = useState('')
  const [sourceExcerpt, setSourceExcerpt] = useState('')
  const [sourceUrl, setSourceUrl] = useState('')

  const [claim, setClaim] = useState('')
  const [checkCriteria, setCheckCriteria] = useState('')
  const [duePreset, setDuePreset] = useState<Exclude<ReviewDuePresetId, 'custom'>>('72h')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setMode(initialMode)
    setClusterId(defaultClusterId || clusters[0]?.id || '__new__')
    setError(null)
  }, [open, initialMode, defaultClusterId, clusters])

  if (!open) return null

  const handleSubmit = (ev: FormEvent) => {
    ev.preventDefault()
    setError(null)

    if (mode === 'source') {
      if (!sourceTitle.trim()) {
        setError('请填写素材标题或核心一句话')
        return
      }
      if (clusterId === '__new__' && !newTopicHeadline.trim()) {
        setError('请填写新议题标题')
        return
      }
      if (!isValidOptionalUrl(sourceUrl)) {
        setError('链接格式需以 http:// 或 https:// 开头')
        return
      }
      onSubmitSource({
        clusterId,
        newTopicHeadline: newTopicHeadline.trim(),
        domainTheme,
        title: sourceTitle.trim(),
        excerpt: sourceExcerpt.trim(),
        url: sourceUrl.trim(),
      })
      setNewTopicHeadline('')
      setSourceTitle('')
      setSourceExcerpt('')
      setSourceUrl('')
      onClose()
      return
    }

    if (!claim.trim()) {
      setError('请填写预测陈述')
      return
    }
    const resolvedCluster =
      clusters.find((item) => item.id === clusterId) ?? clusters[0]
    if (!resolvedCluster) {
      setError('请先添加一个议题后再记录预测')
      return
    }

    onSubmitPrediction({
      clusterId: resolvedCluster.id,
      clusterHeadline: resolvedCluster.headline,
      claim: claim.trim(),
      checkCriteria: checkCriteria.trim(),
      duePreset,
    })
    setClaim('')
    setCheckCriteria('')
    onClose()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="手机端快速记录"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[var(--scrim)]"
      onClick={onClose}
    >
      <div
        className="gn-mobile-sheet animate-modal-in max-h-[88dvh] w-full max-w-lg overflow-y-auto px-4 pt-4"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3">
          <h2 className="gn-ui font-semibold text-[var(--ink)]">快速记录</h2>
          <button
            type="button"
            aria-label="关闭快速记录"
            onClick={onClose}
            className="gn-mobile-touch grid w-11 place-items-center rounded-full border border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2 rounded-full border border-[var(--rule)] bg-[var(--surface-tint)] p-1">
          <button
            type="button"
            onClick={() => {
              setMode('source')
              setError(null)
            }}
            className={cn(
              'gn-mobile-touch gn-caption inline-flex items-center justify-center gap-1.5 rounded-full font-medium',
              mode === 'source'
                ? 'bg-[var(--sheet)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                : 'text-[var(--ink-muted)]',
            )}
          >
            <FilePlus2 size={14} />
            <span>收录素材</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMode('prediction')
              setError(null)
              if (clusterId === '__new__' && clusters[0]) {
                setClusterId(clusters[0].id)
              }
            }}
            className={cn(
              'gn-mobile-touch gn-caption inline-flex items-center justify-center gap-1.5 rounded-full font-medium',
              mode === 'prediction'
                ? 'bg-[var(--sheet)] text-[var(--ink)] shadow-[var(--shadow-card)]'
                : 'text-[var(--ink-muted)]',
            )}
          >
            <BookmarkPlus size={14} />
            <span>记一条预测</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="gn-meta block text-[var(--ink-subtle)]">归属议题</label>
            <select
              value={clusterId}
              onChange={(ev) => setClusterId(ev.target.value)}
              className="gn-input gn-caption mt-1 h-11 w-full"
            >
              {clusters.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.headline}
                </option>
              ))}
              {mode === 'source' && <option value="__new__">+ 新建议题</option>}
            </select>
          </div>

          {mode === 'source' ? (
            <>
              {clusterId === '__new__' && (
                <div className="space-y-2.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface-tint)] p-3">
                  <div>
                    <label className="gn-meta block text-[var(--ink-subtle)]">新议题标题</label>
                    <input
                      type="text"
                      value={newTopicHeadline}
                      onChange={(ev) => setNewTopicHeadline(ev.target.value)}
                      placeholder="例如：移动端本地推理功耗与端云协同"
                      className="gn-input gn-caption mt-1 h-10 w-full"
                    />
                  </div>
                  <div>
                    <label className="gn-meta block text-[var(--ink-subtle)]">所属领域</label>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {DOMAIN_CHOICES.map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setDomainTheme(d)}
                          className={cn(
                            'gn-meta rounded-full border px-3 py-1 font-medium',
                            domainTheme === d
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                              : 'border-[var(--rule)] bg-[var(--sheet)] text-[var(--ink-muted)]',
                          )}
                        >
                          {DOMAIN_LABELS[d]}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label className="gn-meta block text-[var(--ink-subtle)]">素材标题 / 线索摘要</label>
                <input
                  type="text"
                  value={sourceTitle}
                  onChange={(ev) => setSourceTitle(ev.target.value)}
                  placeholder="粘贴文章标题或提炼核心事实"
                  className="gn-input gn-caption mt-1 h-11 w-full"
                />
              </div>

              <div>
                <label className="gn-meta block text-[var(--ink-subtle)]">摘录或笔记（可选）</label>
                <textarea
                  rows={3}
                  value={sourceExcerpt}
                  onChange={(ev) => setSourceExcerpt(ev.target.value)}
                  placeholder="补充关键引用、数据口径或个人判断"
                  className="gn-input gn-caption mt-1 w-full py-2"
                />
              </div>

              <div>
                <label className="gn-meta block text-[var(--ink-subtle)]">原始链接（可选）</label>
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(ev) => setSourceUrl(ev.target.value)}
                  placeholder="https://..."
                  className="gn-input gn-meta mt-1 h-10 w-full font-mono"
                />
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="gn-meta block text-[var(--ink-subtle)]">预测陈述</label>
                <textarea
                  rows={3}
                  value={claim}
                  onChange={(ev) => setClaim(ev.target.value)}
                  placeholder="写下可验证的趋势判断，例如：7 天内主流框架将跟进兼容方案"
                  className="gn-input gn-caption mt-1 w-full py-2"
                />
              </div>

              <div>
                <label className="gn-meta block text-[var(--ink-subtle)]">核验标准（可选）</label>
                <input
                  type="text"
                  value={checkCriteria}
                  onChange={(ev) => setCheckCriteria(ev.target.value)}
                  placeholder="到期时以什么公开事实作为判断依据"
                  className="gn-input gn-caption mt-1 h-11 w-full"
                />
              </div>

              <div>
                <label className="gn-meta block text-[var(--ink-subtle)]">复盘周期</label>
                <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                  {DUE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDuePreset(preset.id)}
                      className={cn(
                        'gn-mobile-touch gn-meta rounded-[var(--r-sm)] border font-medium',
                        duePreset === preset.id
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--surface)]'
                          : 'border-[var(--rule)] bg-[var(--surface-tint)] text-[var(--ink-muted)]',
                      )}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {error && <div className="gn-meta text-[var(--vermilion)]">{error}</div>}

          <div className="flex items-center justify-end gap-2 pt-2">
            <EditorialButton size="md" variant="ghost" onClick={onClose} className="gn-mobile-touch">
              取消
            </EditorialButton>
            <EditorialButton type="submit" size="md" variant="primary" className="gn-mobile-touch">
              {mode === 'source' ? '收录到本地工作台' : '记入预测复盘'}
            </EditorialButton>
          </div>
        </form>
      </div>
    </div>
  )
}
