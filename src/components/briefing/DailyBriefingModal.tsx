import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Bell,
  Copy,
  Download,
  ExternalLink,
  FolderOutput,
  GitBranch,
  Newspaper,
  RefreshCw,
  Sparkles,
  Tag,
  X,
} from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import type { AlertItem, DailyBriefing, DailyBriefingSummary } from '@/contracts/r8'
import { buildBriefingMarkdown } from '@/lib/export-markdown'
import { formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'

type DailyBriefingModalProps = {
  settings: SettingsV1
  alerts: AlertItem[]
  onDismissAlert: (id: string) => void
  onClearAlerts: () => void
  onJumpTopic: (topicId: string) => void
  onJumpAlert: (alert: AlertItem) => void
  onToast: (message: string) => void
  onClose: () => void
}

export function DailyBriefingModal({
  settings,
  alerts,
  onDismissAlert,
  onClearAlerts,
  onJumpTopic,
  onJumpAlert,
  onToast,
  onClose,
}: DailyBriefingModalProps) {
  const panelRef = useRef<HTMLDivElement>(null)
  useDialogFocus(panelRef, onClose)

  const [summaries, setSummaries] = useState<DailyBriefingSummary[]>([])
  const [briefing, setBriefing] = useState<DailyBriefing | null>(null)
  const [selectedDate, setSelectedDate] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)

  const today = () => new Date().toLocaleDateString('sv-SE')
  const loadBriefing = useCallback(async (dateKey?: string) => {
    setLoading(true)
    try {
      const adapter = getPlatformAdapter()
      const [list, current] = await Promise.all([
        adapter.briefing.list(14),
        adapter.briefing.get(dateKey ?? today()),
      ])
      setSummaries(list)
      if (current) {
        setBriefing(current)
        setSelectedDate(current.dateKey)
      } else if (!dateKey) {
        const fresh = await adapter.briefing.generate()
        setBriefing(fresh)
        setSelectedDate(fresh.dateKey)
        const updatedList = await adapter.briefing.list(14)
        setSummaries(updatedList)
      } else {
        setBriefing(null)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBriefing()
  }, [loadBriefing])

  const handleRefresh = async () => {
    if (generating) return
    if (selectedDate && selectedDate !== today()) return loadBriefing()
    setGenerating(true)
    try {
      const adapter = getPlatformAdapter()
      const fresh = await adapter.briefing.generate()
      setBriefing(fresh)
      setSelectedDate(fresh.dateKey)
      setSummaries(await adapter.briefing.list(14))
      onToast(`已刷新 ${fresh.dateKey} 今日速览`)
    } catch {
      onToast('生成今日速览失败，请稍后重试')
    } finally {
      setGenerating(false)
    }
  }

  const handleCopyMarkdown = async () => {
    if (!briefing) return
    const built = buildBriefingMarkdown(briefing)
    try {
      await navigator.clipboard?.writeText(built.markdown)
      onToast('已复制今日速览 Markdown')
    } catch {
      onToast('复制失败，请检查剪贴板权限')
    }
  }

  const handleSaveAs = async () => {
    if (!briefing) return
    const built = buildBriefingMarkdown(briefing)
    const res = await getPlatformAdapter().vault.saveAsMarkdown({
      title: `今日速览-${briefing.dateKey}`,
      markdown: built.markdown,
    })
    if (res.ok) onToast('已保存今日速览 Markdown 笔记')
    else if (!res.canceled && res.error) onToast(res.error)
  }

  const handleWriteToVault = async () => {
    if (!briefing) return
    if (!settings.vault.directory) {
      onToast('请先在「设置 → 阅读与导出」中绑定本地笔记库文件夹')
      return
    }
    const built = buildBriefingMarkdown(briefing)
    const res = await getPlatformAdapter().vault.exportMarkdown({
      kind: 'briefing',
      glassnewsId: built.glassnewsId,
      title: briefing.dateKey,
      markdown: built.markdown,
    })
    if (res.ok) {
      const verb =
        res.action === 'updated'
          ? '已更新'
          : res.action === 'suffixed'
            ? '已另存新稿'
            : '已写入'
      onToast(`${verb}本地笔记库：${res.relativePath || res.filePath || ''}`)
    } else if (res.error) {
      onToast(res.error)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] px-4 py-6 backdrop-blur-[3px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="今日速览"
    >
      <div
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[calc(100vh-64px)] w-[min(860px,95vw)] flex-col overflow-hidden rounded-[var(--r-xl)] border border-[var(--rule-strong)] bg-[var(--surface)] text-[var(--ink)] shadow-xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--rule)] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Newspaper size={18} className="text-[var(--accent)]" aria-hidden="true" />
            <div>
              <h1 className="font-editorial text-[18px] font-semibold leading-tight text-[var(--ink)]">
                今日速览{briefing ? ` · ${briefing.dateKey}` : ''}
              </h1>
              <p className="gn-meta text-[var(--ink-subtle)]">
                本地零 AI 规则汇总 · {briefing ? `生成于 ${formatRelativeTimeZh(briefing.generatedAt)}` : '正在载入'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={13} className={generating ? 'animate-spin' : undefined} />}
              disabled={generating || loading}
              onClick={() => void handleRefresh()}
            >
              {selectedDate && selectedDate !== today() ? '返回今日' : '刷新速览'}
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Copy size={13} />}
              disabled={!briefing}
              onClick={() => void handleCopyMarkdown()}
            >
              复制
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<Download size={13} />}
              disabled={!briefing}
              onClick={() => void handleSaveAs()}
            >
              另存 .md
            </EditorialButton>
            <EditorialButton
              variant="secondary"
              size="sm"
              icon={<FolderOutput size={13} />}
              disabled={!briefing}
              onClick={() => void handleWriteToVault()}
            >
              写入笔记库
            </EditorialButton>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭今日速览"
              className="gn-icon-btn size-7"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Date pills */}
        {summaries.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-[var(--rule)] bg-[var(--surface-tint)]/60 px-6 py-2">
            {summaries.map((item) => {
              const active = item.dateKey === selectedDate
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => void loadBriefing(item.dateKey)}
                  className={cn(
                    'gn-filter-pill shrink-0 font-mono',
                    active && 'gn-filter-pill-active',
                  )}
                >
                  {item.dateKey}
                </button>
              )
            })}
          </div>
        )}

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Active alerts strip */}
          {alerts.length > 0 && (
            <section className="space-y-2 rounded-[var(--r-md)] border border-[var(--amber-ring)] bg-[var(--amber-soft)]/50 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="gn-caption inline-flex items-center gap-1.5 font-semibold text-[var(--ink)]">
                  <Bell size={13} className="text-[var(--amber)]" aria-hidden="true" />
                  近期规则提醒 ({alerts.length})
                </span>
                <EditorialButton variant="ghost" size="sm" onClick={onClearAlerts}>
                  全部清空
                </EditorialButton>
              </div>
              <div className="space-y-1.5">
                {alerts.slice(0, 6).map((alert) => (
                  <div
                    key={alert.id}
                    className="flex items-center justify-between gap-2 rounded-[var(--r-sm)] bg-[var(--surface)]/85 px-2.5 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (alert.targetView === 'briefing') {
                          const targetDate = alert.targetId?.startsWith('briefing:')
                            ? alert.targetId.slice('briefing:'.length)
                            : undefined
                          if (targetDate && targetDate !== selectedDate) {
                            void loadBriefing(targetDate)
                          }
                          onDismissAlert(alert.id)
                          return
                        }
                        onJumpAlert(alert)
                        onClose()
                      }}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="gn-caption truncate font-medium text-[var(--ink)]">{alert.title}</p>
                      {alert.subtitle && (
                        <p className="gn-meta truncate text-[var(--ink-subtle)]">{alert.subtitle}</p>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label="忽略提醒"
                      onClick={() => onDismissAlert(alert.id)}
                      className="gn-icon-btn size-6 shrink-0"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {loading ? (
            <p className="gn-body py-12 text-center text-[var(--ink-subtle)]">正在生成今日速览…</p>
          ) : !briefing ? (
            <p className="gn-body py-12 text-center text-[var(--ink-subtle)]">暂无速览记录。</p>
          ) : (
            <>
              {/* Lead summary */}
              <blockquote className="rounded-[var(--r-md)] border-l-2 border-[var(--accent)] bg-[var(--surface-tint)]/75 px-4 py-3">
                <p className="gn-body leading-relaxed text-[var(--ink)]">
                  {briefing.aiPolishedLead || briefing.leadSummary}
                </p>
              </blockquote>

              {/* 1. Top topics */}
              <section className="space-y-2.5">
                <h2 className="gn-caption flex items-center gap-1.5 border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">
                  <Sparkles size={13} aria-hidden="true" />
                  头版热点 ({briefing.topTopics.length})
                </h2>
                {briefing.topTopics.length === 0 ? (
                  <p className="gn-caption text-[var(--ink-subtle)]">暂无热点聚类，请先同步信源。</p>
                ) : (
                  <ol className="space-y-2">
                    {briefing.topTopics.map((topic, index) => (
                      <li
                        key={topic.topicId}
                        className="flex items-start justify-between gap-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] px-3.5 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onJumpTopic(topic.topicId)
                            onClose()
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="gn-body font-medium text-[var(--ink)] hover:text-[var(--accent)]">
                            <span className="mr-2 font-mono text-[var(--ink-subtle)]">{index + 1}.</span>
                            {topic.headline}
                          </p>
                          <p className="gn-meta mt-0.5 text-[var(--ink-subtle)]">
                            热度 {topic.heatIndex} · {topic.sourceCount} 条信源
                            {topic.sourceLabels.length > 0 ? ` · ${topic.sourceLabels.join(' / ')}` : ''}
                          </p>
                        </button>
                        {/^https?:\/\//i.test(topic.leadUrl) && (
                          <button
                            type="button"
                            aria-label="打开代表原文"
                            onClick={() => void openExternalUrl(topic.leadUrl)}
                            className="gn-icon-btn size-7 shrink-0"
                          >
                            <ExternalLink size={13} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              {/* 2. Keyword hits */}
              {briefing.keywordHits.length > 0 && (
                <section className="space-y-2">
                  <h2 className="gn-caption flex items-center gap-1.5 border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">
                    <Tag size={13} aria-hidden="true" />
                    关注关键词命中 ({briefing.keywordHits.length})
                  </h2>
                  <ul className="space-y-1.5">
                    {briefing.keywordHits.map((hit) => (
                      <li
                        key={`${hit.keyword}-${hit.url}`}
                        className="flex items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="gn-meta mr-2 inline-block rounded bg-[var(--amber-soft)] px-1.5 py-0.5 font-medium text-[var(--ink)]">
                            {hit.keyword}
                          </span>
                          <span className="gn-caption text-[var(--ink)]">{hit.title}</span>
                        </div>
                        {/^https?:\/\//i.test(hit.url) && (
                          <button
                            type="button"
                            aria-label="打开原文"
                            onClick={() => void openExternalUrl(hit.url)}
                            className="gn-icon-btn size-7 shrink-0"
                          >
                            <ExternalLink size={13} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* 3. Watched updates */}
              {briefing.watchedUpdates.length > 0 && (
                <section className="space-y-2">
                  <h2 className="gn-caption border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">
                    关注议题动态 ({briefing.watchedUpdates.length})
                  </h2>
                  <ul className="space-y-1.5">
                    {briefing.watchedUpdates.map((upd) => (
                      <li key={`${upd.topicId}-${upd.updatedAt}`}>
                        <button
                          type="button"
                          onClick={() => {
                            onJumpTopic(upd.topicId)
                            onClose()
                          }}
                          className="w-full rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-2 text-left hover:border-[var(--rule-strong)]"
                        >
                          <p className="gn-caption font-medium text-[var(--ink)]">{upd.headline}</p>
                          <p className="gn-meta text-[var(--ink-muted)]">{upd.changeSummary}</p>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* 4. GitHub releases */}
              {briefing.githubReleases.length > 0 && (
                <section className="space-y-2">
                  <h2 className="gn-caption flex items-center gap-1.5 border-b border-[var(--rule)] pb-1.5 font-semibold text-[var(--ink-muted)]">
                    <GitBranch size={13} aria-hidden="true" />
                    GitHub 新版发布 ({briefing.githubReleases.length})
                  </h2>
                  <ul className="space-y-1.5">
                    {briefing.githubReleases.map((rel) => (
                      <li
                        key={`${rel.repoKey}-${rel.tagName}`}
                        className="flex items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--rule)] px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <span className="gn-caption font-mono font-medium text-[var(--ink)]">
                            {rel.fullName} {rel.tagName}
                          </span>
                          <span className="gn-meta ml-2 text-[var(--ink-muted)]">{rel.title}</span>
                        </div>
                        {/^https?:\/\//i.test(rel.url) && (
                          <button
                            type="button"
                            aria-label="打开 Release"
                            onClick={() => void openExternalUrl(rel.url)}
                            className="gn-icon-btn size-7 shrink-0"
                          >
                            <ExternalLink size={13} />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
