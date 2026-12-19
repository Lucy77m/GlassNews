import { MobileModalDialog } from './MobileModalDialog'
import { useCallback, useEffect, useState } from 'react'
import { Eye, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  deleteMobileSearchWatch,
  deleteMobileWebWatch,
  listMobileSearchWatches,
  listMobileWebWatches,
  previewMobileWebWatch,
  saveMobileSearchWatch,
  saveMobileWebWatch,
  syncMobileSearchWatch,
  syncMobileWebWatch,
  testMobileWebWatchSelectors,
} from '@/mobile/engine'
import type { SearchWatchFeed, WebWatchSource } from '@/contracts/r20'
import type { MobileRepository } from '@/mobile/storage'
import { MobileConfirmSheet } from './MobileConfirmSheet'
import type { MobileTranslateFn } from './time-format'

interface MobileWatchesSheetProps {
  repo: MobileRepository | null
  open: boolean
  t: MobileTranslateFn
  onClose: () => void
  onShowToast: (msg: string) => void
}

type WatchTab = 'web' | 'search'
type PendingDelete = { kind: 'web'; item: WebWatchSource } | { kind: 'search'; item: SearchWatchFeed } | null

const EMPTY_WEB_FORM = {
  id: '',
  name: '',
  pageUrl: '',
  itemSelector: '',
  titleSelector: '',
  linkSelector: '',
  summarySelector: '',
  dateSelector: '',
}

/** Stage A4 W1 — Search Watch & Web Watch management sheet (CRUD, static preview, selector test, sync). */
export function MobileWatchesSheet({ repo, open, t, onClose, onShowToast }: MobileWatchesSheetProps) {
  const [tab, setTab] = useState<WatchTab>('web')
  const [webList, setWebList] = useState<WebWatchSource[]>([])
  const [searchList, setSearchList] = useState<SearchWatchFeed[]>([])
  const [webForm, setWebForm] = useState(EMPTY_WEB_FORM)
  const [searchForm, setSearchForm] = useState({
    id: '',
    name: '',
    query: '',
    provider: 'bing-news-rss',
    customTemplateUrl: '',
    freshnessDays: 7,
  })
  const [busy, setBusy] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete>(null)

  const reload = useCallback(async () => {
    if (!repo) return
    const [web, search] = await Promise.all([listMobileWebWatches(repo), listMobileSearchWatches(repo)])
    setWebList(web)
    setSearchList(search)
  }, [repo])

  useEffect(() => {
    if (open) void reload()
  }, [open, reload])

  if (!open) return null

  const saveWeb = async () => {
    if (!repo || busy) return
    const res = await saveMobileWebWatch(repo, {
      ...(webForm.id ? { id: webForm.id } : {}),
      name: webForm.name,
      pageUrl: webForm.pageUrl,
      itemSelector: webForm.itemSelector,
      titleSelector: webForm.titleSelector,
      linkSelector: webForm.linkSelector,
      summarySelector: webForm.summarySelector,
      dateSelector: webForm.dateSelector,
    })
    if (!res.ok) {
      onShowToast(res.error ?? t('mobile.a3.channels.watchSyncFail'))
      return
    }
    setWebForm(EMPTY_WEB_FORM)
    await reload()
    onShowToast(t('mobile.a3.channels.watchSaved'))
  }

  const saveSearch = async () => {
    if (!repo || busy) return
    const res = await saveMobileSearchWatch(repo, {
      ...(searchForm.id ? { id: searchForm.id } : {}),
      name: searchForm.name,
      query: searchForm.query,
      provider: searchForm.provider as SearchWatchFeed['provider'],
      customTemplateUrl: searchForm.customTemplateUrl,
      freshnessDays: searchForm.freshnessDays,
    })
    if (!res.ok) {
      onShowToast(res.error ?? t('mobile.a3.channels.watchSyncFail'))
      return
    }
    setSearchForm({ id: '', name: '', query: '', provider: 'bing-news-rss', customTemplateUrl: '', freshnessDays: 7 })
    await reload()
    onShowToast(t('mobile.a3.channels.watchSaved'))
  }

  const doDelete = async () => {
    if (!repo || !pendingDelete) return
    const target = pendingDelete
    setPendingDelete(null)
    if (target.kind === 'web') await deleteMobileWebWatch(repo, target.item.id)
    else await deleteMobileSearchWatch(repo, target.item.id)
    await reload()
  }

  const previewWeb = async () => {
    setBusy(true)
    try {
      const res = await previewMobileWebWatch(webForm.pageUrl)
      if (res.ok) {
        onShowToast(t('mobile.a3.channels.watchPreviewCount', { count: res.nodes.length }))
      } else {
        onShowToast(res.error ?? t('mobile.a3.channels.watchSyncFail'))
      }
    } finally {
      setBusy(false)
    }
  }

  const testWeb = async () => {
    setBusy(true)
    try {
      const res = await testMobileWebWatchSelectors({
        pageUrl: webForm.pageUrl,
        itemSelector: webForm.itemSelector,
        titleSelector: webForm.titleSelector,
        linkSelector: webForm.linkSelector,
        summarySelector: webForm.summarySelector,
        dateSelector: webForm.dateSelector,
      })
      if (res.ok) {
        onShowToast(
          t('mobile.a3.channels.watchTestOk', {
            matched: res.matchedCount,
            total: res.totalCandidates,
            coverage: Math.round(res.coverage * 100),
          }),
        )
      } else {
        onShowToast(res.error ?? t('mobile.a3.channels.watchSyncFail'))
      }
    } finally {
      setBusy(false)
    }
  }

  const syncWeb = async (id: string) => {
    if (!repo) return
    const res = await syncMobileWebWatch(repo, id)
    await reload()
    onShowToast(
      res.ok
        ? t('mobile.a3.channels.watchSyncOk', { count: res.imported })
        : (res.error ?? t('mobile.a3.channels.watchSyncFail')),
    )
  }

  const syncSearch = async (id: string) => {
    if (!repo) return
    const res = await syncMobileSearchWatch(repo, id)
    await reload()
    onShowToast(
      res.ok
        ? t('mobile.a3.channels.watchSyncOk', { count: res.imported })
        : (res.error ?? t('mobile.a3.channels.watchSyncFail')),
    )
  }

  const inputCls =
    'gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs text-[var(--ink)]'

  return (
    <MobileModalDialog
      onDismiss={() => { if (!busy) onClose() }}
      className="gn-mobile-dialog fixed inset-0 z-40 flex h-full w-full items-end justify-center bg-black/30 p-3 sm:items-center"
      aria-label={t('mobile.a3.channels.watchesTitle')}
      data-testid="mobile-watches-sheet"
    >
      <div className="gn-mobile-card max-h-[88vh] w-full max-w-lg space-y-3 overflow-y-auto bg-[var(--sheet)] p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--ink)]">{t('mobile.a3.channels.watchesTitle')}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('mobile.a3.common.close')}
            className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1.5">
          {(['web', 'search'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={cn('gn-mobile-capsule flex-1 justify-center', tab === k && 'border-[var(--ink)] font-semibold')}
              data-testid={`watches-tab-${k}`}
            >
              {t(k === 'web' ? 'mobile.a3.channels.watchKind.web' : 'mobile.a3.channels.watchKind.search')}
            </button>
          ))}
        </div>

        {tab === 'web' ? (
          <div className="space-y-3">
            {renderWebForm({ webForm, setWebForm, t, inputCls, saveWeb, busy, previewWeb, testWeb })}

            {renderWebWatches({ webList, t, setWebForm, syncWeb, setPendingDelete })}
          </div>
        ) : (
          renderSearchForm({ searchForm, setSearchForm, t, inputCls, saveSearch, searchList, syncSearch, setPendingDelete })
        )}

        <MobileConfirmSheet
          open={pendingDelete !== null}
          title={t('mobile.a3.common.delete')}
          message={t('mobile.a3.channels.watchDeleteConfirm')}
          danger
          t={t}
          onConfirm={() => void doDelete()}
          onCancel={() => setPendingDelete(null)}
        />
      </div>
    </MobileModalDialog>
  )
}

function renderWebWatches({
  webList,
  t,
  setWebForm,
  syncWeb,
  setPendingDelete,
}: {
  webList: WebWatchSource[]
  t: MobileTranslateFn
  setWebForm: React.Dispatch<React.SetStateAction<{ id: string; name: string; pageUrl: string; itemSelector: string; titleSelector: string; linkSelector: string; summarySelector: string; dateSelector: string; }>>
  syncWeb: (id: string) => Promise<void>
  setPendingDelete: React.Dispatch<React.SetStateAction<PendingDelete>>
}) {
  return (
    webList.length === 0 ? (
      <p className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.watchEmpty')}</p>
    ) : (
      <ul className="space-y-1.5">
        {webList.map((w) => (
          <li key={w.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--rule)] p-2.5 text-xs">
            <button
              type="button"
              onClick={() =>
                setWebForm({
                  id: w.id,
                  name: w.name,
                  pageUrl: w.pageUrl,
                  itemSelector: w.itemSelector,
                  titleSelector: w.titleSelector,
                  linkSelector: w.linkSelector,
                  summarySelector: w.summarySelector,
                  dateSelector: w.dateSelector,
                })
              }
              className="min-w-0 flex-1 text-left"
            >
              <p className="truncate font-medium text-[var(--ink)]">{w.name}</p>
              <p className="truncate text-[var(--muted)]">{w.pageUrl}</p>
            </button>
            <div className="flex shrink-0 gap-1">
              <button
                type="button"
                onClick={() => void syncWeb(w.id)}
                aria-label={t('mobile.a3.channels.watchSyncOne')}
                className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setPendingDelete({ kind: 'web', item: w })}
                aria-label={t('mobile.a3.common.delete')}
                className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    )
  )
}

function renderWebForm({
  webForm,
  setWebForm,
  t,
  inputCls,
  saveWeb,
  busy,
  previewWeb,
  testWeb,
}: {
  webForm: { id: string; name: string; pageUrl: string; itemSelector: string; titleSelector: string; linkSelector: string; summarySelector: string; dateSelector: string; }
  setWebForm: React.Dispatch<React.SetStateAction<{ id: string; name: string; pageUrl: string; itemSelector: string; titleSelector: string; linkSelector: string; summarySelector: string; dateSelector: string; }>>
  t: MobileTranslateFn
  inputCls: "gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs text-[var(--ink)]"
  saveWeb: () => Promise<void>
  busy: boolean
  previewWeb: () => Promise<void>
  testWeb: () => Promise<void>
}) {
  return (
    <div className="space-y-1.5">
      <input
        type="text"
        value={webForm.name}
        onChange={(e) => setWebForm((f) => ({ ...f, name: e.target.value }))}
        placeholder={t('mobile.a3.channels.watchName')}
        className={inputCls}
        data-testid="web-watch-name"
      />
      <input
        type="url"
        value={webForm.pageUrl}
        onChange={(e) => setWebForm((f) => ({ ...f, pageUrl: e.target.value }))}
        placeholder={t('mobile.a3.channels.watchPageUrl')}
        className={inputCls}
        data-testid="web-watch-url"
      />
      <input
        type="text"
        value={webForm.itemSelector}
        onChange={(e) => setWebForm((f) => ({ ...f, itemSelector: e.target.value }))}
        aria-label={t('mobile.a3.channels.watchSelectors')}
        placeholder={t('mobile.a3.channels.watchSelectors')}
        className={inputCls}
      />
      <div className="grid grid-cols-2 gap-1.5">
        <input
          type="text"
          value={webForm.titleSelector}
          onChange={(e) => setWebForm((f) => ({ ...f, titleSelector: e.target.value }))}
          aria-label={t('mobile.a3.channels.watchSelectors')}
          placeholder="title"
          className={inputCls}
        />
        <input
          type="text"
          value={webForm.linkSelector}
          onChange={(e) => setWebForm((f) => ({ ...f, linkSelector: e.target.value }))}
          aria-label={t('mobile.a3.channels.watchSelectors')}
          placeholder="link"
          className={inputCls}
        />
      </div>
      <input
        type="text"
        value={webForm.summarySelector}
        onChange={(e) => setWebForm((f) => ({ ...f, summarySelector: e.target.value }))}
        aria-label={t('mobile.a3.channels.watchOptional')}
        placeholder={t('mobile.a3.channels.watchOptional')}
        className={inputCls}
      />
      <input
        type="text"
        value={webForm.dateSelector}
        onChange={(e) => setWebForm((f) => ({ ...f, dateSelector: e.target.value }))}
        aria-label={t('mobile.a3.channels.watchOptional')}
        placeholder="date"
        className={inputCls}
      />
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => void saveWeb()} className="gn-mobile-capsule gap-1 text-xs">
          <Plus className="h-3.5 w-3.5" />
          {t('mobile.a3.common.save')}
        </button>
        <button type="button" disabled={busy} onClick={() => void previewWeb()} className="gn-mobile-capsule gap-1 text-xs">
          <Eye className="h-3.5 w-3.5" />
          {t('mobile.a3.channels.watchPreview')}
        </button>
        <button type="button" disabled={busy} onClick={() => void testWeb()} className="gn-mobile-capsule gap-1 text-xs">
          <Play className="h-3.5 w-3.5" />
          {t('mobile.a3.channels.watchTest')}
        </button>
      </div>
    </div>
  )
}

function renderSearchForm({
  searchForm,
  setSearchForm,
  t,
  inputCls,
  saveSearch,
  searchList,
  syncSearch,
  setPendingDelete,
}: {
  searchForm: { id: string; name: string; query: string; provider: string; customTemplateUrl: string; freshnessDays: number; }
  setSearchForm: React.Dispatch<React.SetStateAction<{ id: string; name: string; query: string; provider: string; customTemplateUrl: string; freshnessDays: number; }>>
  t: MobileTranslateFn
  inputCls: "gn-mobile-touch w-full rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] px-3 text-xs text-[var(--ink)]"
  saveSearch: () => Promise<void>
  searchList: SearchWatchFeed[]
  syncSearch: (id: string) => Promise<void>
  setPendingDelete: React.Dispatch<React.SetStateAction<PendingDelete>>
}) {
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <input
          type="text"
          value={searchForm.name}
          onChange={(e) => setSearchForm((f) => ({ ...f, name: e.target.value }))}
          placeholder={t('mobile.a3.channels.watchName')}
          className={inputCls}
          data-testid="search-watch-name"
        />
        <input
          type="text"
          value={searchForm.query}
          onChange={(e) => setSearchForm((f) => ({ ...f, query: e.target.value }))}
          placeholder={t('mobile.a3.channels.searchQueryLabel')}
          className={inputCls}
          data-testid="search-watch-query"
        />
        <select
          value={searchForm.provider}
          onChange={(e) => setSearchForm((f) => ({ ...f, provider: e.target.value }))}
          aria-label={t('mobile.a3.channels.searchProviderLabel')}
          className={inputCls}
        >
          <option value="bing-news-rss">bing-news-rss</option>
          <option value="google-news-rss">google-news-rss</option>
          <option value="custom-rss-template">custom-rss-template</option>
        </select>
        {searchForm.provider === 'custom-rss-template' ? (
          <input
            type="url"
            value={searchForm.customTemplateUrl}
            onChange={(e) => setSearchForm((f) => ({ ...f, customTemplateUrl: e.target.value }))}
            placeholder={t('mobile.a3.channels.searchTemplateLabel')}
            className={inputCls}
          />
        ) : null}
        <label className="block space-y-1 text-xs text-[var(--muted)]">
          <span>{t('mobile.a3.channels.searchFreshness')}</span>
          <input
            type="number"
            min={1}
            max={30}
            value={searchForm.freshnessDays}
            onChange={(e) => setSearchForm((f) => ({ ...f, freshnessDays: Number(e.target.value) || 7 }))}
            className={inputCls}
          />
        </label>
        <button type="button" onClick={() => void saveSearch()} className="gn-mobile-capsule gap-1 text-xs">
          <Plus className="h-3.5 w-3.5" />
          {t('mobile.a3.common.save')}
        </button>
      </div>

      {searchList.length === 0 ? (
        <p className="text-xs text-[var(--muted)]">{t('mobile.a3.channels.watchEmpty')}</p>
      ) : (
        <ul className="space-y-1.5">
          {searchList.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--rule)] p-2.5 text-xs">
              <button
                type="button"
                onClick={() =>
                  setSearchForm({
                    id: s.id,
                    name: s.name,
                    query: s.query,
                    provider: s.provider,
                    customTemplateUrl: s.customTemplateUrl,
                    freshnessDays: s.freshnessDays,
                  })
                }
                className="min-w-0 flex-1 text-left"
              >
                <p className="truncate font-medium text-[var(--ink)]">{s.name}</p>
                <p className="truncate text-[var(--muted)]">{s.query} · {s.provider}</p>
              </button>
              <div className="flex shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => void syncSearch(s.id)}
                  aria-label={t('mobile.a3.channels.watchSyncOne')}
                  className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setPendingDelete({ kind: 'search', item: s })}
                  aria-label={t('mobile.a3.common.delete')}
                  className="gn-mobile-touch inline-flex items-center justify-center rounded-full border border-[var(--rule)] p-2 text-[var(--muted)]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
