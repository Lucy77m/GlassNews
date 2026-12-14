import { useEffect, useMemo, useRef, useState } from 'react'
import { Copy, Download, FileText, FolderOutput, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassButton, GlassCard } from '@/components/liquid-glass'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import type { DebateSession, TopicCluster } from '@/contracts/glassnews'
import type { SwarmExportDigest } from '@/contracts/swarm'
import { getDomainTheme } from '@/lib/cluster-metrics'
import { buildReviewMarkdown } from '@/lib/export-markdown'
import { renderBroadsheetPosterDataUrl } from '@/lib/export-poster'
import { resolveTranslationEntry, useTranslationState } from '@/lib/translation-store'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { getPlatformAdapter } from '@/platform'
import { formatExportFilename } from '@/settings/defaults'
import type { PaperThemeId, DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import { getExportLightOptics } from '@/styles/palette'

type ExportPreviewModalProps = {
  cluster: TopicCluster
  debate: DebateSession | undefined
  settings?: SettingsV1
  exportSettings?: SettingsV1['export']
  paperTheme?: PaperThemeId
  exiting?: boolean
  /** R10：该议题最新趋势推演摘要，可勾选附带导出。 */
  swarmDigest?: SwarmExportDigest | null
  onClose: () => void
  onToast: (message: string) => void
}

type ExportTab = 'poster' | 'markdown'

export function ExportPreviewModal({
  cluster,
  debate,
  settings,
  exportSettings,
  paperTheme = 'studio-white',
  exiting = false,
  swarmDigest = null,
  onClose,
  onToast,
}: ExportPreviewModalProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  useDialogFocus(cardRef, onClose, !exiting)
  const translationState = useTranslationState()

  const defaultFormat = exportSettings?.defaultFormat ?? 'poster'
  const posterScale = exportSettings?.posterScale ?? 2
  const includeSourceFooter = exportSettings?.includeSourceFooter ?? true
  const filenameTemplate = exportSettings?.filenameTemplate ?? '{id}-glassnews-{date}'
  const domainId = getDomainTheme(cluster).id

  const [tab, setTab] = useState<ExportTab>(defaultFormat)
  const [includeTranslations, setIncludeTranslations] = useState(
    settings?.translation.includeInMarkdownExport ?? true,
  )
  const [includeSwarm, setIncludeSwarm] = useState(Boolean(swarmDigest))
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null)
  const [renderingPoster, setRenderingPoster] = useState(true)
  const [posterError, setPosterError] = useState('')
  const [retry, setRetry] = useState(0)
  const [exportingVault, setExportingVault] = useState(false)

  const markdown = useMemo(
    () =>
      buildReviewMarkdown(cluster, debate, {
        includeSourceFooter,
        includeTranslations: Boolean(settings && includeTranslations),
        resolveTranslation: settings
          ? (text) => resolveTranslationEntry(text, settings)
          : undefined,
        swarm: swarmDigest,
        includeSwarm,
      }),
    [
      cluster,
      debate,
      includeSourceFooter,
      includeTranslations,
      settings,
      translationState.revision,
      swarmDigest,
      includeSwarm,
    ],
  )

  useEffect(() => {
    let cancelled = false
    setRenderingPoster(true)
    setPosterDataUrl(null)
    setPosterError('')
    const rafId = window.requestAnimationFrame(() => {
      try {
        const nextUrl = renderBroadsheetPosterDataUrl(cluster, debate, {
          scale: posterScale,
          includeSourceFooter,
          paperTheme,
        })
        if (!cancelled) setPosterDataUrl(nextUrl)
      } catch {
        if (!cancelled) setPosterError('图片生成失败，请重试或导出文稿。')
      } finally {
        if (!cancelled) setRenderingPoster(false)
      }
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(rafId)
    }
  }, [cluster, debate, posterScale, includeSourceFooter, paperTheme, retry])

  const mdFilename = useMemo(
    () => formatExportFilename(filenameTemplate, { id: cluster.id, domain: domainId, ext: 'md' }),
    [filenameTemplate, cluster.id, domainId],
  )
  const pngFilename = useMemo(
    () => formatExportFilename(filenameTemplate, { id: cluster.id, domain: domainId, ext: 'png' }),
    [filenameTemplate, cluster.id, domainId],
  )

  const copyMarkdown = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(markdown)
      onToast('Markdown 文稿已复制到剪贴板')
    } catch {
      onToast('复制失败，请手动选择文稿或下载文件')
    }
  }

  const downloadMarkdown = async () => {
    const res = await getPlatformAdapter().vault.saveAsMarkdown({
      title: cluster.headline,
      markdown,
      suggestedFilename: mdFilename,
    })
    if (res.ok) {
      onToast(`已保存 ${res.filePath || mdFilename}`)
    } else if (!res.canceled && res.error) {
      onToast(res.error)
    }
  }

  const writeToVault = async () => {
    if (exportingVault) return
    if (!settings?.vault.directory) {
      onToast('请先在「设置 → 阅读与导出」中绑定本地笔记库文件夹')
      return
    }
    setExportingVault(true)
    try {
      const res = await getPlatformAdapter().vault.exportMarkdown({
        kind: 'topic',
        glassnewsId: `topic:${cluster.id}`,
        title: cluster.headline,
        markdown,
        suggestedFilename: mdFilename,
      })
      if (res.ok) {
        const verb =
          res.action === 'updated'
            ? '已更新'
            : res.action === 'suffixed'
              ? '已另存新稿'
              : '已写入'
        onToast(`${verb}本地笔记库：${res.relativePath || res.filePath || mdFilename}`)
      } else if (res.error) {
        onToast(res.error)
      }
    } finally {
      setExportingVault(false)
    }
  }

  const downloadPng = () => {
    if (!posterDataUrl) return
    const link = document.createElement('a')
    link.href = posterDataUrl
    link.download = pngFilename
    link.click()
    onToast(`已发起下载 ${pngFilename}`)
  }

  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] px-6 pt-[56px] pb-6 backdrop-blur-[4px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="导出分析报告"
    >
      <div ref={cardRef} onClick={(event) => event.stopPropagation()}>
        <GlassCard
          tint={0.78}
          blur={10}
          optics={getExportLightOptics(paperTheme)}
          className={cn(
            'flex max-h-[calc(100vh-84px)] w-[min(860px,94vw)] flex-col rounded-[var(--r-xl)] text-[var(--ink)]',
            exiting ? 'animate-modal-out' : 'animate-modal-in',
          )}
        >
          <div className="flex items-center justify-between border-b border-[var(--rule)] px-6 py-4">
            <div>
              <div className="gn-meta text-[var(--ink-subtle)]">导出本地分析报告</div>
              <h2 className="font-editorial gn-section-title mt-0.5 font-semibold text-[var(--ink)]">
                {cluster.headline}
              </h2>
            </div>

            <button
              type="button"
              data-autofocus
              aria-label="关闭导出预览"
              onClick={onClose}
              className="gn-icon-btn size-8"
            >
              <X size={16} />
            </button>
          </div>

          <div className="border-b border-[var(--rule)] px-6 py-2.5">
            <SegmentedControl<ExportTab>
              ariaLabel="选择导出预览格式"
              compact
              value={tab}
              onChange={setTab}
              options={[
                { value: 'poster', label: `专题图片 (PNG · ${posterScale} 倍高清)` },
                { value: 'markdown', label: 'Markdown 文稿 (.md)' },
              ]}
            />
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {tab === 'poster' ? (
              renderingPoster ? (
                <div className="gn-ui flex min-h-[260px] items-center justify-center rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/65 text-[var(--ink-muted)]">
                  正在生成高清图片…
                </div>
              ) : posterDataUrl ? (
                <div className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/75 p-3">
                  <img
                    src={posterDataUrl}
                    alt={`GlassNews ${posterScale} 倍高清专题图片预览`}
                    className="mx-auto block h-auto w-full max-w-[780px] rounded-[var(--r-sm)] border border-[var(--rule)]"
                  />
                </div>
              ) : (
                <div className="gn-ui py-12 text-center text-[var(--ink-subtle)]">
                  <p role="alert">{posterError || '当前环境暂不支持图片预览。'}</p>
                  <button type="button" className="gn-input mt-3 px-3 py-2" onClick={() => setRetry((value) => value + 1)}>重新生成</button>
                </div>
              )
            ) : (
              <div className="overflow-hidden rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)]/90">
                <div className="gn-caption flex flex-wrap items-center justify-between gap-2 border-b border-[var(--rule)] px-4 py-2.5 text-[var(--ink-muted)]">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <FileText size={14} />
                    <span>{mdFilename}</span>
                  </span>
                  <div className="flex items-center gap-3">
                    {settings && includeSourceFooter && (
                      <label className="gn-meta inline-flex cursor-pointer items-center gap-1.5 text-[var(--ink-muted)]">
                        <input
                          type="checkbox"
                          checked={includeTranslations}
                          onChange={(e) => setIncludeTranslations(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        <span>附带信源译文</span>
                      </label>
                    )}
                    {swarmDigest && (
                      <label className="gn-meta inline-flex cursor-pointer items-center gap-1.5 text-[var(--ink-muted)]">
                        <input
                          type="checkbox"
                          aria-label="附带趋势推演摘要"
                          checked={includeSwarm}
                          onChange={(e) => setIncludeSwarm(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        <span>附带趋势推演摘要</span>
                      </label>
                    )}
                    <EditorialButton
                      variant="secondary"
                      size="sm"
                      icon={<Copy size={12} />}
                      onClick={() => void copyMarkdown()}
                      className="text-[var(--accent)]"
                    >
                      复制全文
                    </EditorialButton>
                  </div>
                </div>
                <pre className="gn-caption max-h-[420px] overflow-auto p-4 font-mono leading-[1.6] text-[var(--ink)] whitespace-pre-wrap">
                  {markdown}
                </pre>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--rule)] px-6 py-4">
            <span className="gn-meta text-[var(--ink-muted)]">
              在本地生成并导出，不上传任何服务器
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              <EditorialButton
                variant="secondary"
                size="md"
                icon={<FolderOutput size={14} />}
                disabled={exportingVault}
                onClick={() => void writeToVault()}
              >
                {exportingVault ? '写入中…' : '写入本地笔记库'}
              </EditorialButton>

              <EditorialButton
                variant="secondary"
                size="md"
                icon={<FileText size={14} />}
                onClick={() => void downloadMarkdown()}
              >
                保存文稿 (.md)
              </EditorialButton>

              <GlassButton
                size="sm"
                material="tinted"
                pull={false}
                icon={<Download size={14} />}
                iconPosition="start"
                onClick={downloadPng}
                disabled={renderingPoster || !posterDataUrl}
                className="bg-[var(--accent)] text-[var(--surface)]"
              >
                保存图片 (PNG)
              </GlassButton>
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  )
}
