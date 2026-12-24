import type { ToastFn } from '@/lib/toast-store'
import { useGuardedClose } from '@/lib/unsaved-guard'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import type { WebWatchPreviewResult } from '@/contracts/r20'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type {
  SanitizedPreviewNode,
  SelectorRecipe,
  WebWatchSelectorTestResult,
} from '@/contracts/r20'
import type { TopicCategory } from '@/contracts/glassnews'
import { useI18n } from '@/i18n/useI18n'
import { CATEGORY_LABELS } from '@/lib/workspace-filters'
import { getR20Bridge } from '@/platform/r20-bridge'
import { WebWatchList } from './WebWatchList'
import { exportRecipeJson, validateRecipeJson } from '@/lib/selector-infer'

const CATEGORIES = ['hot', 'ai', 'tech', 'finance', 'society', 'culture', 'sports'] as const
type CategoryValue = Exclude<TopicCategory, 'all'>

type WebWatchPickerModalProps = {
  open: boolean
  initialUrl?: string
  onClose: () => void
  onToast?: ToastFn
}

const SELECTOR_FIELDS = ['itemSelector', 'titleSelector', 'linkSelector', 'summarySelector', 'dateSelector'] as const
type SelectorField = (typeof SELECTOR_FIELDS)[number]
type SelectorState = Record<SelectorField, string>

function selectorLabelKey(field: SelectorField) {
  if (field === 'itemSelector') return 'r20.webWatch.itemSelector' as const
  if (field === 'titleSelector') return 'r20.webWatch.titleSelector' as const
  if (field === 'linkSelector') return 'r20.webWatch.linkSelector' as const
  if (field === 'summarySelector') return 'r20.webWatch.summarySelector' as const
  return 'r20.webWatch.dateSelector' as const
}

const EMPTY_SELECTORS: SelectorState = {
  itemSelector: '',
  titleSelector: '',
  linkSelector: '',
  summarySelector: '',
  dateSelector: '',
}

function applyRecipeToSelectors(recipe: Partial<SelectorRecipe>): SelectorState {
  return {
    itemSelector: recipe.itemSelector ?? '',
    titleSelector: recipe.titleSelector ?? '',
    linkSelector: recipe.linkSelector ?? '',
    summarySelector: recipe.summarySelector ?? '',
    dateSelector: recipe.dateSelector ?? '',
  }
}

/** 将安全预览节点渲染为纯 React 树（零 dangerouslySetInnerHTML、零脚本执行面）。 */
function PreviewNodeTree({
  node,
  depth,
  selected,
  onPick,
}: {
  node: SanitizedPreviewNode
  depth: number
  selected: Set<string>
  onPick: (node: SanitizedPreviewNode) => void
}): ReactNode {
  const path = node.pickerPath ?? ''
  const isCandidate = node.candidateIndex !== undefined
  const isSelected = Boolean(path && selected.has(path))
  return (
    <div style={{ marginLeft: Math.min(depth, 8) * 10 }} className="border-l border-[var(--rule)] pl-1.5">
      <button
        type="button"
        disabled={!path}
        onClick={() => {
          if (path) onPick(node)
        }}
        className={
          isSelected
            ? 'gn-meta my-0.5 block max-w-full cursor-pointer truncate rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1 py-0.5 text-left text-[var(--accent)]'
            : isCandidate
              ? 'gn-meta my-0.5 block max-w-full cursor-pointer truncate rounded-[var(--r-xs)] border border-dashed border-[var(--rule)] px-1 py-0.5 text-left text-[var(--ink)] hover:border-[var(--accent-border)]'
              : 'gn-meta my-0.5 block max-w-full cursor-pointer truncate rounded-[var(--r-xs)] px-1 py-0.5 text-left text-[var(--ink-muted)] hover:text-[var(--ink)]'
        }
      >
        <span className="font-semibold">{node.tag}</span>
        {node.candidateIndex !== undefined ? ` #${node.candidateIndex + 1}` : ''}
        {node.text ? ` · ${node.text.slice(0, 80)}` : ''}
        {node.href ? ` → ${node.href.slice(0, 60)}` : ''}
      </button>
      {node.children.map((child) => (
        <PreviewNodeTree key={child.pickerPath ?? `${path}-${child.tag}-${child.text ?? ''}-${child.href ?? ''}`} node={child} depth={depth + 1} selected={selected} onPick={onPick} />
      ))}
    </div>
  )
}

export function WebWatchPickerModal({ open, initialUrl, onClose, onToast }: WebWatchPickerModalProps) {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const bridge = useMemo(() => getR20Bridge(), [])
  const [pageUrl, setPageUrl] = useState(initialUrl ?? '')
  const [previewing, setPreviewing] = useState(false)
  const [preview, setPreview] = useState<Awaited<ReturnType<NonNullable<typeof bridge>['webWatch']['preview']>> | null>(null)
  const [selectedPaths, setSelectedPaths] = useState<string[]>([])
  const [selectors, setSelectors] = useState<SelectorState>(EMPTY_SELECTORS)
  const [name, setName] = useState('')
  const [category, setCategory] = useState<CategoryValue>('hot')
  const [region, setRegion] = useState<'cn' | 'global'>('cn')
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<WebWatchSelectorTestResult | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [recipeText, setRecipeText] = useState('')
  const [savedCount, setSavedCount] = useState(0)

  const sessionKey = `${open}:${initialUrl ?? ''}`
  const [prevSessionKey, setPrevSessionKey] = useState(sessionKey)
  if (prevSessionKey !== sessionKey) {
    setPrevSessionKey(sessionKey)
    if (open) {
      if (initialUrl) setPageUrl(initialUrl)
      setError(null)
      setNotice(null)
    }
  }

  const dirty = open && (name.trim() !== '' || pageUrl.trim() !== (initialUrl ?? '') || Object.values(selectors).some(Boolean))
  const title = t('r20.webWatch.editingTitle')
  const close = useGuardedClose(title, dirty, onClose)
  useDialogFocus(dialogRef, close, open)

  if (!open) return null

  const patchSelector = (field: SelectorField, value: string) => {
    setSelectors((prev) => ({ ...prev, [field]: value }))
  }

  const loadPreview = async () => {
    if (!bridge || previewing) return
    setPreviewing(true)
    setError(null)
    setNotice(null)
    setTestResult(null)
    setSelectedPaths([])
    try {
      const result = await bridge.webWatch.preview(pageUrl.trim())
      if (!result.ok) {
        setPreview(null)
        setError(t('r20.webWatch.error', { error: result.error ?? '' }))
        return
      }
      setPreview(result)
      if (result.inferredRecipe) {
        setSelectors(applyRecipeToSelectors(result.inferredRecipe))
        setRecipeText(exportRecipeJson(result.inferredRecipe))
      }
    } catch (err) {
      setError(t('r20.webWatch.error', { error: err instanceof Error ? err.message : '' }))
    } finally {
      setPreviewing(false)
    }
  }

  const pickNode = (node: SanitizedPreviewNode) => {
    const path = node.pickerPath
    if (!path) return
    setSelectedPaths((prev) => {
      if (prev.includes(path)) return prev.filter((item) => item !== path)
      if (prev.length >= 2) return [prev[1], path]
      return [...prev, path]
    })
  }

  const inferFromPoints = async (count: 1 | 2) => {
    if (!bridge) return
    if (!preview) {
      setError(t('r20.webWatch.noPreview'))
      return
    }
    if (selectedPaths.length < count) return
    setError(null)
    setTesting(true)
    try {
      const targetUrl = preview.finalUrl || pageUrl.trim()
      const result = await bridge.webWatch.inferSelectors({
        pageUrl: targetUrl,
        pointPaths: selectedPaths.slice(0, count),
      })
      if (!result.ok) {
        setError(t('r20.webWatch.error', { error: result.error ?? '' }))
        return
      }
      setSelectors({
        itemSelector: result.itemSelector,
        titleSelector: result.titleSelector,
        linkSelector: result.linkSelector,
        summarySelector: result.summarySelector,
        dateSelector: result.dateSelector,
      })
      setTestResult(result)
      if (result.recipe) setRecipeText(exportRecipeJson(result.recipe))
    } catch (err) {
      setError(t('r20.webWatch.error', { error: err instanceof Error ? err.message : '' }))
    } finally {
      setTesting(false)
    }
  }

  const testSelectors = async () => {
    if (!bridge || testing) return
    setTesting(true)
    setError(null)
    try {
      const result = await bridge.webWatch.testSelectors({
        pageUrl: (preview?.finalUrl || pageUrl).trim(),
        ...selectors,
      })
      setTestResult(result)
      if (!result.ok && result.error) setError(t('r20.webWatch.error', { error: result.error }))
    } catch (err) {
      setError(t('r20.webWatch.error', { error: err instanceof Error ? err.message : '' }))
    } finally {
      setTesting(false)
    }
  }

  const save = async () => {
    if (!bridge || saving) return
    setSaving(true)
    setError(null)
    try {
      const result = await bridge.webWatch.create({
        name: name.trim(),
        pageUrl: (preview?.finalUrl || pageUrl).trim(),
        ...selectors,
        category,
        region,
      })
      if (!result.ok) {
        setError(t('r20.webWatch.error', { error: result.error ?? '' }))
        return
      }
      setName('')
      setPageUrl(initialUrl ?? '')
      setSelectors(EMPTY_SELECTORS)
      setPreview(null)
      setNotice(t('r20.webWatch.itemsCount', { count: 0 }))
      onToast?.(t('r20.webWatch.save'), 'success')
      setSavedCount((count) => count + 1)
    } catch (err) {
      setError(t('r20.webWatch.error', { error: err instanceof Error ? err.message : '' }))
    } finally {
      setSaving(false)
    }
  }

  const importRecipe = () => {
    const validated = validateRecipeJson(recipeText)
    if (!validated.ok) {
      setError(t('r20.webWatch.recipeInvalid', { error: validated.error }))
      return
    }
    setError(null)
    setSelectors(applyRecipeToSelectors(validated.recipe))
    setTestResult(null)
  }

  const exportRecipe = () => {
    const recipe: SelectorRecipe = {
      version: 1,
      ...(preview?.finalUrl || pageUrl ? { pageUrl: preview?.finalUrl || pageUrl.trim() } : {}),
      ...selectors,
      confidence: preview?.inferredRecipe?.confidence ?? 0,
      matchedCount: testResult?.matchedCount ?? 0,
      totalCandidates: testResult?.totalCandidates ?? 0,
    }
    setRecipeText(exportRecipeJson(recipe))
  }

  return (
    <dialog ref={dialogRef} open className="fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-[var(--scrim)] p-4" aria-modal="true" aria-label={t('r20.webWatch.editingTitle')}>
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={close} className="absolute inset-0 cursor-default" />
      <div className="relative flex max-h-[92vh] w-[min(980px,96vw)] flex-col overflow-hidden rounded-[var(--r-lg)] border border-[var(--rule-strong)] bg-[var(--paper)] shadow-[var(--shadow-popover)]">
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--rule)] px-4 py-3">
          <div>
            <h2 className="font-editorial gn-section-title font-semibold text-[var(--ink)]">{t('r20.webWatch.editingTitle')}</h2>
            <p className="gn-meta text-[var(--ink-muted)]">{t('r20.webWatch.description')}</p>
          </div>
          <button type="button" className="gn-icon-btn size-7" aria-label={t('r20.webWatch.cancel')} onClick={close}>
            <X size={16} aria-hidden />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3">
          {renderWatchUrl({ t, pageUrl, setPageUrl, previewing, loadPreview })}

          {error && <p className="gn-field-error" role="alert">{error}</p>}
          {notice && <p className="gn-meta text-[var(--ink-muted)]" role="status">{notice}</p>}

          {renderSelectorPreview({ preview, t, selectedPaths, pickNode, testing, inferFromPoints, selectors, patchSelector, testSelectors, testResult })}

          <div className="grid gap-2 sm:grid-cols-4">
            <label className="gn-meta block text-[var(--ink-muted)] sm:col-span-2">
              <span>{t('r20.webWatch.name')}</span>
              <input value={name} onChange={(event) => setName(event.target.value)} className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]" />
            </label>
            <label className="gn-meta block text-[var(--ink-muted)]">
              <span>{t('r20.webWatch.category')}</span>
              <select value={category} onChange={(event) => setCategory(event.target.value as CategoryValue)} className="gn-caption mt-1 w-full cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]">
                {CATEGORIES.map((item) => <option key={item} value={item}>{CATEGORY_LABELS[item]}</option>)}
              </select>
            </label>
            <label className="gn-meta block text-[var(--ink-muted)]">
              <span>{t('r20.webWatch.region')}</span>
              <select value={region} onChange={(event) => setRegion(event.target.value === 'global' ? 'global' : 'cn')} className="gn-caption mt-1 w-full cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]">
                <option value="cn">{t('r20.webWatch.regionCn')}</option>
                <option value="global">{t('r20.webWatch.regionGlobal')}</option>
              </select>
            </label>
          </div>
          <button
            type="button"
            disabled={saving || !name.trim() || !selectors.itemSelector.trim() || !pageUrl.trim()}
            className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1.5 font-medium text-[var(--accent)] disabled:opacity-50"
            onClick={() => void save()}
          >
            {saving ? t('r20.webWatch.saving') : t('r20.webWatch.save')}
          </button>

          {renderRecipe({ t, recipeText, setRecipeText, importRecipe, exportRecipe })}

          <WebWatchList version={savedCount} />
        </div>
      </div>
    </dialog>
  )
}

function renderWatchUrl({
  t,
  pageUrl,
  setPageUrl,
  previewing,
  loadPreview,
}: {
  t: ReturnType<typeof useI18n>['t']
  pageUrl: string
  setPageUrl: React.Dispatch<React.SetStateAction<string>>
  previewing: boolean
  loadPreview: () => Promise<void>
}) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="gn-meta min-w-[240px] flex-1 text-[var(--ink-muted)]">
        <span>{t('r20.webWatch.pageUrl')}</span>
        <input
          type="url"
          value={pageUrl}
          onChange={(event) => setPageUrl(event.target.value)}
          className="gn-caption mt-1 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--surface)] px-2 py-1 text-[var(--ink)]"
        />
      </label>
      <button
        type="button"
        disabled={previewing || !pageUrl.trim()}
        className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-medium text-[var(--accent)] disabled:opacity-50"
        onClick={() => void loadPreview()}
      >
        {previewing ? t('r20.webWatch.previewing') : t('r20.webWatch.loadPreview')}
      </button>
    </div>
  )
}

function renderRecipe({ t, recipeText, setRecipeText, importRecipe, exportRecipe }: {
  t: ReturnType<typeof useI18n>['t']
  recipeText: string
  setRecipeText: (value: string) => void
  importRecipe: () => void
  exportRecipe: () => void
}) {
  return (
    <section className="space-y-1.5 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-2">
      <p className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r20.webWatch.recipeTitle')}</p>
      <textarea
        aria-label={t('r20.webWatch.recipeJson')}
        rows={4}
        value={recipeText}
        onChange={(event) => setRecipeText(event.target.value)}
        className="gn-meta w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 font-mono text-[var(--ink)]"
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)]" onClick={importRecipe}>
          {t('r20.webWatch.importRecipe')}
        </button>
        <button type="button" className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)]" onClick={exportRecipe}>
          {t('r20.webWatch.exportRecipe')}
        </button>
      </div>
    </section>
  )
}

function renderSelectorPreview({
  preview,
  t,
  selectedPaths,
  pickNode,
  testing,
  inferFromPoints,
  selectors,
  patchSelector,
  testSelectors,
  testResult,
}: {
  preview: WebWatchPreviewResult | null
  t: ReturnType<typeof useI18n>['t']
  selectedPaths: string[]
  pickNode: (node: SanitizedPreviewNode) => void
  testing: boolean
  inferFromPoints: (count: 1 | 2) => Promise<void>
  selectors: SelectorState
  patchSelector: (field: SelectorField, value: string) => void
  testSelectors: () => Promise<void>
  testResult: WebWatchSelectorTestResult | null
}) {
  return (
    preview && (
      <div className="grid gap-3 lg:grid-cols-2">
        <section aria-label={t('r20.webWatch.previewTitle')} className="space-y-1 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-2">
          <p className="gn-meta font-semibold text-[var(--ink-muted)]">{t('r20.webWatch.previewTitle')}</p>
          <p className="gn-meta text-[var(--ink-subtle)]">{t('r20.webWatch.clickNodeHint')}</p>
          <p className="gn-meta text-[var(--ink-muted)]">{t('r20.webWatch.selectedPoints', { count: selectedPaths.length })}</p>
          <div className="max-h-72 overflow-y-auto rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] p-1.5">
            {preview.nodes.map((node) => (
              <PreviewNodeTree
                key={node.pickerPath ?? `root-${node.tag}-${node.text ?? ''}-${node.href ?? ''}`}
                node={node}
                depth={0}
                selected={new Set(selectedPaths)}
                onPick={pickNode}
              />
            ))}
          </div>
        </section>

        <section className="space-y-2 rounded-[var(--r-sm)] border border-[var(--rule)] bg-[var(--surface)] p-2">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={testing || selectedPaths.length < 1}
              className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1 text-[var(--accent)] disabled:opacity-50"
              onClick={() => void inferFromPoints(1)}
            >
              {t('r20.webWatch.inferOnePoint')}
            </button>
            <button
              type="button"
              disabled={testing || selectedPaths.length < 2}
              className="gn-meta cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2 py-1 text-[var(--ink-muted)] disabled:opacity-50"
              onClick={() => void inferFromPoints(2)}
            >
              {t('r20.webWatch.inferTwoPoints')}
            </button>
          </div>
          {SELECTOR_FIELDS.map((field) => (
            <label key={field} className="gn-meta block text-[var(--ink-muted)]">
              <span>{t(selectorLabelKey(field))}</span>
              <input
                value={selectors[field]}
                onChange={(event) => patchSelector(field, event.target.value)}
                className="gn-caption mt-0.5 w-full rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] px-2 py-1 text-[var(--ink)]"
              />
            </label>
          ))}
          <p className="gn-meta text-[var(--ink-subtle)]">{t('r20.webWatch.dateHint')}</p>
          <button
            type="button"
            disabled={testing}
            className="gn-caption cursor-pointer rounded-[var(--r-xs)] border border-[var(--rule)] px-2.5 py-1.5 text-[var(--ink-muted)] disabled:opacity-50"
            onClick={() => void testSelectors()}
          >
            {testing ? t('r20.webWatch.testing') : t('r20.webWatch.testSelectors')}
          </button>
          {testResult && (
            <div className="rounded-[var(--r-xs)] border border-[var(--rule)] bg-[var(--paper)] p-2">
              <p className="gn-meta text-[var(--ink-muted)]">
                {t('r20.webWatch.matchCount', { matched: testResult.matchedCount, total: testResult.totalCandidates })} · {t('r20.webWatch.coverage', { coverage: Math.round(testResult.coverage * 100) })}
              </p>
              <ul className="mt-1 max-h-36 space-y-1 overflow-y-auto">
                {testResult.items.slice(0, 8).map((item) => (
                  <li key={item.link} className="gn-meta truncate text-[var(--ink)]">
                    <span className="font-medium">{item.title}</span>
                    <span className="block truncate text-[var(--ink-subtle)]">{item.link}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    )
  )
}
