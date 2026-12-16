import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassTabs } from '@/components/liquid-glass'
import { ArrowLeft, Bookmark, BookmarkCheck, Languages, ListTree, RotateCw, Search, Volume2, VolumeX } from 'lucide-react'
import { MoreActions } from '@/components/common/MoreActions'
import type { ArticleDocument, ReaderWebBilingualEngine } from '@/contracts/backend'
import type { SourceItem } from '@/contracts/glassnews'
import type { ArticleHighlight } from '@/contracts/r8'
import { buildArticleMarkdown } from '@/lib/export-markdown'
import { displaySourceName, formatDateZh, formatRelativeTimeZh, openExternalUrl } from '@/lib/format'
import { resolveTranslationEntry, setSessionDisplayMode } from '@/lib/translation-store'
import { getPlatformAdapter } from '@/platform'
import type { DesktopSettingsV1 as SettingsV1 } from '@/settings/schema'
import type { ArticleReaderPaneProps } from './ArticleReaderPane'
import type { useArticleDocument } from './hooks/useArticleDocument'
import type { useArticleReaderTools } from './hooks/useArticleReaderTools'
import type { useReaderWebHost } from './hooks/useReaderWebHost'
import { useReaderWebBilingual } from './hooks/useReaderWebBilingual'

type ArticleData = ReturnType<typeof useArticleDocument>
type ReaderWebHost = ReturnType<typeof useReaderWebHost>
type ReaderTools = ReturnType<typeof useArticleReaderTools>

interface ArticleToolbarProps {
  onBack: ArticleReaderPaneProps['onBack']
  backLabel: string
  sourceStack: SourceItem[]
  handleBackNavigation: () => void
  inWebMode: boolean
  readerWebApi: ReaderWebHost['readerWebApi']
  clearWebSession: ReaderWebHost['clearWebSession']
  clearingWebSession: boolean
  webState: ReaderWebHost['webState']
  pageDomain: string | undefined
  activeSource: SourceItem
  tocItems: ReaderTools['tocItems']
  tocOpen: boolean
  setTocOpen: ReaderTools['setTocOpen']
  setFindOpen: ReaderTools['setFindOpen']
  findOpen: boolean
  hasValidExternalUrl: boolean
  switchToMode: ReaderWebHost['switchToMode']
  isForeignArticle: boolean
  settings: SettingsV1 | undefined
  bilingualActive: boolean
  translatingArticle: boolean
  loading: boolean
  showOriginal: boolean
  titleTranslation: ArticleData['titleTranslation']
  handleTranslateArticle: ArticleData['handleTranslateArticle']
  activeSaved: boolean
  onToggleSave: ArticleReaderPaneProps['onToggleSave']
  setReaderMenuOpen: ReaderTools['setReaderMenuOpen']
  displayMode: ArticleData['displayMode']
  onOpenAiDesk: ArticleReaderPaneProps['onOpenAiDesk']
  hasFreeOrSampleInArticle: boolean
  handleForceRefresh: () => void
  doc: ArticleDocument | null
  highlights: ArticleHighlight[]
  savedNote: ArticleReaderPaneProps['savedNote']
  savedTags: ArticleReaderPaneProps['savedTags']
  onToast: ArticleReaderPaneProps['onToast']
  extraActions: ArticleReaderPaneProps['extraActions']
}

export function ArticleToolbar({
  onBack, backLabel, sourceStack, handleBackNavigation, inWebMode, readerWebApi, clearWebSession, clearingWebSession, webState, pageDomain, activeSource, tocItems, tocOpen, setTocOpen, setFindOpen, findOpen, hasValidExternalUrl, switchToMode, isForeignArticle, settings, bilingualActive, translatingArticle, loading, showOriginal, titleTranslation, handleTranslateArticle, activeSaved, onToggleSave, setReaderMenuOpen, displayMode, onOpenAiDesk, hasFreeOrSampleInArticle, handleForceRefresh, doc, highlights, savedNote, savedTags, onToast, extraActions,
}: ArticleToolbarProps) {
  const webBilingual = useReaderWebBilingual({ readerWebApi, webState, inWebMode, onToast })
  return (
      <div role="toolbar" aria-label="正文阅读工具"
        className="relative z-10 flex h-12 shrink-0 items-center justify-between gap-1.5 border-b border-[var(--rule)] px-2.5 lg:px-4">
        <div className="gn-meta flex min-w-0 items-center gap-1.5 text-[var(--ink-muted)]">
          {(onBack || sourceStack.length > 1) && (
            <button type="button" className="gn-icon-btn size-7 shrink-0"
              aria-label={sourceStack.length > 1 ? '返回上一篇' : backLabel}
              title={sourceStack.length > 1 ? '返回上一篇' : backLabel}
              onClick={handleBackNavigation}><ArrowLeft size={15} /></button>
          )}
          {inWebMode && readerWebApi && (
            <>
              <button type="button" aria-label="网页后退" title="网页后退" className="gn-icon-btn size-7 shrink-0"
                disabled={clearingWebSession || !webState?.canGoBack} onClick={() => void readerWebApi.goBack()}><ArrowLeft size={14} /></button>
              <button type="button" aria-label="刷新网页" title="刷新网页" className="gn-icon-btn size-7 shrink-0"
                disabled={clearingWebSession} onClick={() => void readerWebApi.reload()}><RotateCw size={14} className={webState?.loading ? 'animate-spin' : undefined} /></button>
            </>
          )}
          <span className="min-w-0 truncate" title={inWebMode ? pageDomain : formatDateZh(activeSource.publishedAt)}>
            {clearingWebSession ? '正在清理网页登录会话…' : inWebMode ? pageDomain : displaySourceName(activeSource) + ' · ' + formatRelativeTimeZh(activeSource.publishedAt)}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!inWebMode && tocItems.length > 0 && (
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label="文章目录"
              aria-expanded={tocOpen}
              title="文章目录"
              onClick={() => {
                setFindOpen(false)
                setTocOpen((prev) => !prev)
              }}
            >
              <ListTree size={14} aria-hidden />
            </button>
          )}
          {!inWebMode && doc && doc.blocks.length > 0 && (
            <button
              type="button"
              className="gn-reader-mini-btn"
              aria-label="文内查找"
              aria-expanded={findOpen}
              title="文内查找 (Ctrl+F)"
              onClick={() => {
                setTocOpen(false)
                setFindOpen((prev) => !prev)
              }}
            >
              <Search size={14} aria-hidden />
            </button>
          )}
          {hasValidExternalUrl && readerWebApi && (
            <GlassTabs size="xs" aria-label="阅读模式切换" value={inWebMode ? 'web' : 'pure'}
              onValueChange={switchToMode} options={[
                { value: 'pure', label: '纯净阅读' }, { value: 'web', label: '原貌网页' },
              ]} />
          )}
          {webBilingual.visible && webBilingual.hasBilingualApi && (
            <>
              <button type="button" className="gn-reader-mini-btn"
                aria-label={webBilingual.active ? '还原原文' : '双语对照'}
                aria-pressed={webBilingual.active}
                title={webBilingual.error ?? (webBilingual.active ? '还原原文' : '原貌网页双语对照翻译')}
                disabled={clearingWebSession || webBilingual.pending}
                onClick={() => void webBilingual.toggleBilingual()}>
                <Languages size={14} aria-hidden className={webBilingual.running ? 'animate-pulse text-[var(--accent)]' : webBilingual.active ? 'text-[var(--accent)]' : undefined} />
              </button>
              {webBilingual.active && (
                <span className="gn-meta hidden items-center gap-1 text-[var(--ink-muted)] lg:inline-flex"
                  title={`已译 ${webBilingual.progress.translated} / 共 ${webBilingual.progress.total} 段`}>
                  {webBilingual.running
                    ? `${webBilingual.progress.translated}/${webBilingual.progress.total || '…'}`
                    : webBilingual.bilingual.status === 'complete' ? '双语完成' : '双语'}
                </span>
              )}
              <select aria-label="双语翻译引擎"
                className="gn-select h-7 rounded border border-[var(--rule)] bg-[var(--sheet)] px-1 text-[12px] text-[var(--ink-muted)]"
                value={webBilingual.engine}
                disabled={clearingWebSession || webBilingual.pending}
                onChange={(event) => void webBilingual.switchEngine(event.target.value as ReaderWebBilingualEngine)}>
                {(Object.keys(webBilingual.engineLabels) as ReaderWebBilingualEngine[]).map((engine) => (
                  <option key={engine} value={engine}>{webBilingual.engineLabels[engine]}</option>
                ))}
              </select>
              {webBilingual.showMute && webBilingual.hasMuteApi && (
                <button type="button" className="gn-reader-mini-btn"
                  aria-label={webBilingual.muted ? '取消静音' : '静音'}
                  aria-pressed={webBilingual.muted}
                  title={webBilingual.muted ? '取消静音' : '静音网页媒体'}
                  onClick={() => void webBilingual.toggleMute()}>
                  {webBilingual.muted ? <VolumeX size={14} aria-hidden /> : <Volume2 size={14} aria-hidden />}
                </button>
              )}
            </>
          )}
          <GlassButtonGroup material="tinted" size="sm" tint={0.48} tempo="quick" aria-label="文章操作" className="gn-tinted-capsule">
            {!inWebMode && isForeignArticle && settings && (
              <GlassButtonGroupItem aria-label="翻译" title={bilingualActive ? '显示原文' : '翻译'}
                aria-pressed={bilingualActive} className="!px-0 w-7"
                disabled={translatingArticle || loading} onClick={() => {
                  if (bilingualActive) setSessionDisplayMode('original')
                  else if (showOriginal && titleTranslation) setSessionDisplayMode('bilingual')
                  else void handleTranslateArticle()
                }}>
                <Languages size={15} className={bilingualActive ? 'text-[var(--accent)]' : undefined} />
              </GlassButtonGroupItem>
            )}
            <GlassButtonGroupItem aria-label={activeSaved ? '取消收藏' : '收藏'} title={activeSaved ? '取消收藏' : '收藏'}
              aria-pressed={activeSaved} className="!px-0 w-7" onClick={() => onToggleSave(activeSource)}>
              {activeSaved ? <BookmarkCheck size={15} className="text-[var(--accent)]" /> : <Bookmark size={15} />}
            </GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <MoreActions label="阅读更多" triggerVariant="glass-group-item" onOpenChange={setReaderMenuOpen}>
              {!inWebMode && isForeignArticle && (
                <div role="group" aria-label="翻译显示方式">
                  {([['bilingual', '双语'], ['translated', '译文'], ['original', '原文']] as const).map(([mode, label]) => (
                    <button key={mode} type="button" aria-pressed={displayMode === mode}
                      onClick={() => setSessionDisplayMode(mode)}>{label}</button>
                  ))}
                </div>
              )}
              {onOpenAiDesk && <button type="button" onClick={() => onOpenAiDesk(activeSource)}>AI 深入研判</button>}
              {!inWebMode && hasFreeOrSampleInArticle && (
                <button type="button" disabled={translatingArticle || loading}
                  onClick={() => void handleTranslateArticle('byok-llm')}>改用 AI 精译</button>
              )}
              {!inWebMode && <button type="button" disabled={loading} onClick={handleForceRefresh}>重新抓取正文</button>}
              <button
                type="button"
                onClick={() => {
                  const built = buildArticleMarkdown({
                    source: activeSource,
                    doc,
                    highlights,
                    note: savedNote,
                    tags: savedTags,
                    includeBody: settings?.vault.includeBodyInExport ?? true,
                    includeTranslation: settings?.vault.includeTranslationInExport ?? false,
                    resolveTranslation: settings
                      ? (text) => resolveTranslationEntry(text, settings)
                      : undefined,
                  })
                  void navigator.clipboard
                    ?.writeText(built.markdown)
                    .then(() => onToast?.('已复制 Markdown 笔记'))
                    .catch(() => onToast?.('复制失败，请检查剪贴板权限'))
                }}
              >
                复制 Markdown
              </button>
              <button
                type="button"
                onClick={() => {
                  const built = buildArticleMarkdown({
                    source: activeSource,
                    doc,
                    highlights,
                    note: savedNote,
                    tags: savedTags,
                    includeBody: settings?.vault.includeBodyInExport ?? true,
                    includeTranslation: settings?.vault.includeTranslationInExport ?? false,
                    resolveTranslation: settings
                      ? (text) => resolveTranslationEntry(text, settings)
                      : undefined,
                  })
                  void getPlatformAdapter()
                    .vault.saveAsMarkdown({
                      title: doc?.title || activeSource.title,
                      markdown: built.markdown,
                    })
                    .then((res) => {
                      if (res.ok) onToast?.('已保存 Markdown 笔记')
                      else if (!res.canceled && res.error) onToast?.(res.error)
                    })
                    .catch(() => onToast?.('另存 Markdown 失败，请检查本地笔记库权限'))
                }}
              >
                另存为 .md
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!settings?.vault.directory) {
                    onToast?.('请先在「设置 → 阅读与导出」中绑定本地笔记库文件夹')
                    return
                  }
                  const built = buildArticleMarkdown({
                    source: activeSource,
                    doc,
                    highlights,
                    note: savedNote,
                    tags: savedTags,
                    includeBody: settings.vault.includeBodyInExport,
                    includeTranslation: settings.vault.includeTranslationInExport,
                    resolveTranslation: (text) => resolveTranslationEntry(text, settings),
                  })
                  void getPlatformAdapter()
                    .vault.exportMarkdown({
                      kind: 'article',
                      glassnewsId: built.glassnewsId,
                      title: doc?.title || activeSource.title,
                      markdown: built.markdown,
                    })
                    .then((res) => {
                      if (res.ok) {
                        const verb =
                          res.action === 'updated'
                            ? '已更新'
                            : res.action === 'suffixed'
                              ? '已另存新稿'
                              : '已写入'
                        onToast?.(`${verb}本地笔记库：${res.relativePath || res.filePath || ''}`)
                      } else if (res.error) {
                        onToast?.(res.error)
                      }
                    })
                    .catch(() => onToast?.('写入本地笔记库失败，请重试'))
                }}
              >
                写入本地笔记库
              </button>
              {inWebMode && readerWebApi && (
                <button type="button" disabled={clearingWebSession} onClick={() => {
                  void clearWebSession().then((ok) => onToast?.(
                    ok ? '已清理内嵌网页登录会话与缓存。' : '未能清理内嵌网页登录会话与缓存，请重试。',
                  ))
                }}>清理登录会话</button>
              )}
              {hasValidExternalUrl && <button type="button" onClick={() => void openExternalUrl(activeSource.url)}>在浏览器打开原文</button>}
              {extraActions}
            </MoreActions>
          </GlassButtonGroup>
        </div>
      </div>
  )
}
