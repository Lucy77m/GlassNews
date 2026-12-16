import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, BookmarkPlus, Clipboard, Languages, Layers3, Link2, X } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { GlassButton, GlassCard } from '@/components/liquid-glass'
import { SegmentedControl } from '@/components/settings/controls/SegmentedControl'
import { GlassNewsMark } from '@/components/shell/GlassNewsMark'
import type { TopicCluster, TopicDomainTheme } from '@/contracts/glassnews'
import type { TranslationTargetLang } from '@/contracts/translation'
import {
  detectTextLanguage,
  formatDetectedLanguageLabel,
  needsTranslation,
} from '@/lib/translation-lang'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import type { CapturePayload, CaptureTargetMode } from '@/lib/workspace-actions'
import { DOMAIN_LABELS } from '@/lib/workspace-filters'
import { getPlatformAdapter } from '@/platform'
import { getLightGlassCardOptics, type PaperThemeId } from '@/styles/palette'

export type CaptureSubmitPayload = CapturePayload

export type CaptureSubmitOutcome = {
  /** 素材已落盘（独立窗通知失败时仍为 true） */
  saved?: boolean
  /** 主窗口是否已收到刷新跳转通知；false 表示已保存但未通知 */
  notified?: boolean
}

export type CaptureSubmitHandler = (
  payload: CaptureSubmitPayload,
) => void | Promise<void | CaptureSubmitOutcome>

type CapturePanelProps = {
  isStandalone?: boolean
  captureShortcutLabel?: string
  paperTheme?: PaperThemeId
  targetLang?: TranslationTargetLang
  translationEngineReady?: boolean
  clusters: TopicCluster[]
  defaultClusterId: string
  exiting?: boolean
  onClose: () => void
  onSubmit: CaptureSubmitHandler
}

function CapturePanel({
  isStandalone = false,
  captureShortcutLabel = 'Ctrl + Shift + G',
  paperTheme = 'studio-white',
  targetLang = 'zh-CN',
  translationEngineReady = false,
  clusters,
  defaultClusterId,
  exiting = false,
  onClose,
  onSubmit,
}: CapturePanelProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const compactCapture = isStandalone && getPlatformAdapter().desktop?.platform === 'linux'
  useDialogFocus(cardRef, onClose, !exiting)

  const [value, setValue] = useState('')
  const [clipboardError, setClipboardError] = useState('')
  const [targetMode, setTargetMode] = useState<CaptureTargetMode>(
    clusters.length > 0 ? 'existing' : 'new',
  )
  const [selectedClusterId, setSelectedClusterId] = useState(
    defaultClusterId || clusters[0]?.id || '',
  )
  const [newHeadline, setNewHeadline] = useState('')
  const [domainTheme, setDomainTheme] = useState<TopicDomainTheme>('ai')
  const [translateImmediately, setTranslateImmediately] = useState(translationEngineReady)

  const detectedForeignLang = useMemo(() => {
    if (!needsTranslation(value, targetLang)) return null
    return detectTextLanguage(value)
  }, [value, targetLang])

  useEffect(() => {
    if (clusters.length === 0 && targetMode === 'existing') {
      setTargetMode('new')
    }
    if (!clusters.some((item) => item.id === selectedClusterId)) {
      setSelectedClusterId(defaultClusterId || clusters[0]?.id || '')
    }
  }, [clusters, defaultClusterId, selectedClusterId, targetMode])

  const handlePasteClipboard = async () => {
    setClipboardError('')
    try {
      if (!navigator.clipboard?.readText) throw new Error('clipboard unavailable')
      const clipText = await navigator.clipboard.readText()
      if (clipText && clipText.trim()) {
        setValue(clipText.trim())
        return
      }
      setClipboardError('剪贴板中没有可导入的文本，请直接粘贴或输入。')
    } catch {
      setClipboardError('无法读取剪贴板，请使用 Ctrl+V 粘贴素材。')
    }
  }

  const [submitting,setSubmitting]=useState(false)
  const [submitError,setSubmitError]=useState('')
  const [submitNotice,setSubmitNotice]=useState('')

  // 独立快捕窗隐藏后复用同一窗口实例：重新聚焦时清掉上一轮残留的错误与提示
  useEffect(() => {
    if (!isStandalone) return
    const desktop = getPlatformAdapter().desktop
    if (!desktop?.onCaptureFocus) return
    return desktop.onCaptureFocus(() => {
      setClipboardError('')
      setSubmitError('')
      setSubmitNotice('')
    })
  }, [isStandalone])

  const closePanel = () => {
    setClipboardError('')
    setSubmitError('')
    setSubmitNotice('')
    onClose()
  }

  const submitWithAction = async (action: CapturePayload['action']) => {
    const trimmed = value.trim()
    if (!trimmed || submitting) return
    setSubmitting(true)
    setSubmitError('')
    setSubmitNotice('')
    try{
      const outcome = await onSubmit({
        action,
        targetMode,
        clusterId: targetMode === 'existing' ? selectedClusterId || clusters[0]?.id : undefined,
        newTopicHeadline: targetMode === 'new' ? newHeadline.trim() || undefined : undefined,
        domainTheme: targetMode === 'new' ? domainTheme : undefined,
        rawInput: trimmed,
        translateImmediately: Boolean(detectedForeignLang && translateImmediately),
      })
      setValue('')
      setNewHeadline('')
      if (outcome && outcome.notified === false) {
        setSubmitNotice('素材已保存，但未能通知主窗口；请在主窗口刷新查看，无需重复提交。')
      }
    }catch(error){
      setSubmitError(error instanceof Error ? error.message : '提交失败，请检查后重试')
    }finally{setSubmitting(false)}
  }

  const clipboardAlert = clipboardError && <p role="alert" className="gn-caption rounded-[var(--r-sm)] bg-[var(--surface)] p-3 text-[var(--vermilion)]">{clipboardError}</p>
  return (
    <div ref={cardRef} className={compactCapture ? 'w-full' : undefined}>
      {!compactCapture && clipboardAlert}
      <GlassCard
        tint={0.72}
        blur={10}
        optics={getLightGlassCardOptics(paperTheme)}
        className={cn(
          exiting ? 'animate-modal-out' : 'animate-modal-in',
          compactCapture
            ? 'flex max-h-[calc(100dvh-36px)] w-full flex-col rounded-[var(--r-xl)] p-4 text-[var(--ink)]'
            : isStandalone
              ? 'w-full rounded-[var(--r-xl)] p-5 text-[var(--ink)]'
              : 'flex max-h-[calc(100vh-84px)] w-[min(660px,92vw)] flex-col rounded-[var(--r-xl)] p-7 text-[var(--ink)]',
        )}
      >
        <div
          className={
            isStandalone
              ? 'app-drag-region flex shrink-0 items-start justify-between gap-4'
              : 'flex items-start justify-between gap-4'
          }
        >
          <div>
            <div className="gn-meta flex items-center gap-2 font-medium text-[var(--ink-muted)]">
              <GlassNewsMark size={15} />
              <span>导入素材</span>
            </div>
            <h2 className={cn('font-editorial mt-2 font-semibold text-[var(--ink)]', compactCapture ? 'text-lg' : 'gn-section-title')}>
              {compactCapture ? '粘贴链接或摘录，保存到议题库' : '粘贴文章链接或讨论摘录，写入议题库并对比分析'}
            </h2>
          </div>

          <button
            type="button"
            aria-label="关闭导入素材"
            onClick={closePanel}
            className="app-no-drag gn-icon-btn size-8"
          >
            <X size={16} />
          </button>
        </div>

        <div
          className={
            compactCapture
              ? 'mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1'
              : isStandalone
                ? 'mt-4 space-y-3'
                : 'mt-4 min-h-0 flex-1 space-y-3 overflow-y-auto pr-0.5'
          }
        >
          {compactCapture && clipboardAlert}
          <div className="space-y-3 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--paper)]/85 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="gn-meta font-medium text-[var(--ink-muted)]">写入目标</span>
            <SegmentedControl<CaptureTargetMode>
              ariaLabel="导入写入目标"
              compact
              value={targetMode}
              onChange={(next) => {
                if (next === 'existing' && clusters.length === 0) return
                setTargetMode(next)
              }}
              options={
                clusters.length > 0
                  ? [
                      { value: 'existing', label: '追加到已有热点' },
                      { value: 'new', label: '新建本地热点' },
                    ]
                  : [{ value: 'new', label: '新建本地热点' }]
              }
            />
          </div>

          {targetMode === 'existing' ? (
            <select
              aria-label="选择目标议题"
              value={selectedClusterId}
              onChange={(event) => setSelectedClusterId(event.target.value)}
              className="gn-input gn-caption h-9 w-full cursor-pointer font-medium"
            >
              {clusters.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.headline}
                </option>
              ))}
            </select>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
              <input
                type="text"
                aria-label="新议题标题"
                value={newHeadline}
                onChange={(event) => setNewHeadline(event.target.value)}
                placeholder="新议题标题（留空则自动根据正文提炼）"
                className="gn-input gn-caption h-9 w-full"
              />
              <select
                aria-label="新议题领域"
                value={domainTheme}
                onChange={(event) => setDomainTheme(event.target.value as TopicDomainTheme)}
                className="gn-input gn-caption h-9 w-full cursor-pointer"
              >
                <option value="ai">{DOMAIN_LABELS.ai}</option>
                <option value="finance">{DOMAIN_LABELS.finance}</option>
                <option value="governance">{DOMAIN_LABELS.governance}</option>
                <option value="creator">{DOMAIN_LABELS.creator}</option>
              </select>
            </div>
          )}
        </div>

        <textarea
          data-autofocus
          aria-label="输入或粘贴链接与讨论摘录"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="粘贴网页链接或文本摘录，保存为参考信源或生成多方研判与趋势推演…"
          className={
            isStandalone
              ? 'gn-input gn-body mt-3 min-h-[96px] w-full resize-y rounded-[var(--r-md)] p-3.5'
              : 'gn-input gn-body mt-3 min-h-[140px] w-full resize-y rounded-[var(--r-md)] p-4'
          }
        />

        <div className="gn-caption mt-3 flex flex-wrap items-center gap-2.5">
          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Link2 size={13} />}
            onClick={() => setValue('https://demo.invalid/demo-source')}
          >
            填入演示占位链接
          </EditorialButton>

          <EditorialButton
            variant="secondary"
            size="sm"
            icon={<Clipboard size={13} />}
            onClick={() => void handlePasteClipboard()}
          >
            读取剪贴板
          </EditorialButton>

          <span className="gn-meta ml-auto flex items-center gap-1.5 text-[var(--ink-muted)]">
            <span>快捷键</span>
            <kbd className="gn-kbd">{captureShortcutLabel}</kbd>
          </span>
        </div>

        {detectedForeignLang && (
          <div className="gn-caption mt-3 flex flex-wrap items-center justify-between gap-2 rounded-[var(--r-sm)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2 text-[var(--ink)]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)]">
              <Languages size={14} />
              <span>已识别为{formatDetectedLanguageLabel(detectedForeignLang)}素材</span>
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--ink)]">
              <input
                type="checkbox"
                checked={translateImmediately}
                onChange={(e) => setTranslateImmediately(e.target.checked)}
                className="accent-[var(--accent)]"
              />
              <span>
                保存后立即翻译
                {!translationEngineReady && (
                  <span className="gn-meta ml-1 text-[var(--ink-muted)]">（需先配置密钥或 Ollama）</span>
                )}
              </span>
            </label>
          </div>
        )}
        </div>

        {submitError && (
          <p role="alert" className={cn('gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--vermilion)] bg-[var(--surface)] px-3 py-2 text-[var(--vermilion)]', compactCapture && 'max-h-14 shrink-0 overflow-y-auto')}>
            {submitError}（输入已保留，可直接修改后重试）
          </p>
        )}

        {submitNotice && (
          <p role="status" className={cn('gn-caption mt-3 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2 text-[var(--ink-muted)]', compactCapture && 'max-h-14 shrink-0 overflow-y-auto')}>
            {submitNotice}
          </p>
        )}

        <div className={cn('flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-[var(--rule)]', compactCapture ? 'mt-3 pt-3' : 'mt-5 pt-4')}>
          <EditorialButton variant="ghost" size={compactCapture ? 'sm' : 'md'} onClick={closePanel}>
            取消
          </EditorialButton>

          <EditorialButton
            variant={compactCapture ? 'primary' : 'secondary'}
            size={compactCapture ? 'sm' : 'md'}
            disabled={submitting||!value.trim()}
            icon={<BookmarkPlus size={14} />}
            onClick={() => submitWithAction('save')}
          >
            仅保存到本地并更新变化
          </EditorialButton>

          <EditorialButton
            variant={compactCapture ? 'ghost' : 'secondary'}
            size={compactCapture ? 'sm' : 'md'}
            disabled={submitting||!value.trim()}
            icon={<Layers3 size={14} />}
            onClick={() => submitWithAction('swarm')}
          >
            直接推演趋势
          </EditorialButton>

          <GlassButton
            size="sm"
            material="tinted"
            pull={false}
            icon={<ArrowUpRight size={15} />}
            onClick={() => submitWithAction('debate')}
            disabled={submitting||!value.trim()}
            className="bg-[var(--accent)] text-[var(--surface)]"
          >
            开始多方研判
          </GlassButton>
        </div>
      </GlassCard>
    </div>
  )
}

export function QuickCaptureModal({
  captureShortcutLabel,
  paperTheme,
  targetLang,
  translationEngineReady,
  clusters,
  defaultClusterId,
  exiting = false,
  onClose,
  onSubmit,
}: {
  captureShortcutLabel?: string
  paperTheme?: PaperThemeId
  targetLang?: TranslationTargetLang
  translationEngineReady?: boolean
  clusters: TopicCluster[]
  defaultClusterId: string
  exiting?: boolean
  onClose: () => void
  onSubmit: CaptureSubmitHandler
}) {
  return (
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] px-6 pt-[56px] pb-6 backdrop-blur-[4px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="导入素材"
    >
      <div onClick={(event) => event.stopPropagation()}>
        <CapturePanel
          captureShortcutLabel={captureShortcutLabel}
          paperTheme={paperTheme}
          targetLang={targetLang}
          translationEngineReady={translationEngineReady}
          clusters={clusters}
          defaultClusterId={defaultClusterId}
          exiting={exiting}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      </div>
    </div>
  )
}

export function CaptureWindowView({
  captureShortcutLabel,
  paperTheme,
  targetLang,
  translationEngineReady,
  clusters,
  defaultClusterId,
  onClose,
  onSubmit,
}: {
  captureShortcutLabel?: string
  paperTheme?: PaperThemeId
  targetLang?: TranslationTargetLang
  translationEngineReady?: boolean
  clusters: TopicCluster[]
  defaultClusterId: string
  onClose: () => void
  onSubmit: CaptureSubmitHandler
}) {
  return (
    <div className="capture-shell">
      <CapturePanel
        isStandalone
        captureShortcutLabel={captureShortcutLabel}
        paperTheme={paperTheme}
        targetLang={targetLang}
        translationEngineReady={translationEngineReady}
        clusters={clusters}
        defaultClusterId={defaultClusterId}
        onClose={onClose}
        onSubmit={onSubmit}
      />
    </div>
  )
}
