import { Bookmark, ExternalLink, Headphones, Languages, Pin, Share2, Sparkles, Type, Volume2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { TranslationTargetLang } from '@/contracts/translation'
import type { MobileArticleResult } from '@/mobile/engine'
import type { MobileSettings } from '@/mobile/storage'
import type { TranslationDisplayMode } from './MobileReaderBlocks'
import type { MobileTranslateFn } from './time-format'

/* i18n-exempt-start: native language endonyms for translation target selector */
const TARGET_LANGS: Array<{ id: TranslationTargetLang; label: string }> = [
  { id: 'zh-CN', label: '中文' },
  { id: 'en', label: 'EN' },
  { id: 'ja', label: '日本語' },
  { id: 'ko', label: '한국어' },
]
/* i18n-exempt-end */

export interface MobileReaderPodcastInfo {
  audioUrl: string
  audioMime?: string
  audioDurationSec?: number
}

export interface MobileReaderToolsBarProps {
  article: MobileArticleResult | null
  settings: MobileSettings
  isBookmarked: boolean
  translating: boolean
  aiBusy: boolean
  aiSummary: string | null
  translationsActive: boolean
  displayMode: TranslationDisplayMode
  targetLang: TranslationTargetLang
  ttsAvailable: boolean
  podcast: MobileReaderPodcastInfo | null
  t: MobileTranslateFn
  onTranslate: (lang?: TranslationTargetLang) => void
  onAiSummary: () => void
  onStartTts: () => void
  onPlayPodcast: () => void
  onBookmark: () => void
  onPinOffline: () => void
  onShare: () => void
  onOpenOriginal: () => void
  onSetDisplayMode: (mode: TranslationDisplayMode) => void
  onUpdateSettings: (patch: Partial<MobileSettings>) => Promise<void>
}

const BTN = 'gn-mobile-touch inline-flex items-center gap-1 rounded-full border border-[var(--rule-strong)] px-3 text-xs font-medium'

/**
 * Stage A3 D6 — reader deep-water tools bar: free key-less translation, optional BYOK AI
 * summary, TTS/podcast, font-family/line-height presets, bookmark/pin, share and
 * original-link plus the translation display-mode controls. Zero WebGL glass.
 */
export function MobileReaderToolsBar(props: MobileReaderToolsBarProps) {
  const {
    article,
    settings,
    isBookmarked,
    translating,
    aiBusy,
    aiSummary,
    translationsActive,
    displayMode,
    targetLang,
    ttsAvailable,
    podcast,
    t,
    onTranslate,
    onAiSummary,
    onStartTts,
    onPlayPodcast,
    onBookmark,
    onPinOffline,
    onShare,
    onOpenOriginal,
    onSetDisplayMode,
    onUpdateSettings,
  } = props

  return (
    <>
      {aiSummary ? (
        <div className="space-y-1.5 rounded-lg border border-[var(--rule-strong)] bg-[var(--canvas)] p-3 text-xs">
          <p className="font-semibold">{t('mobile.a3.reader.aiSummary')}</p>
          <p className="whitespace-pre-line leading-relaxed">{aiSummary}</p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5 pt-1">
        <button
          type="button"
          disabled={translating || !article || article.blocks.length === 0}
          onClick={() => onTranslate()}
          className={cn(BTN, 'disabled:opacity-50')}
        >
          <Languages className="h-3.5 w-3.5" />
          <span>{translating ? t('mobile.reader.translating') : t('mobile.reader.translate')}</span>
        </button>

        <button
          type="button"
          disabled={aiBusy || !article || article.status !== 'ready'}
          onClick={onAiSummary}
          className={cn(BTN, 'disabled:opacity-50')}
          data-testid="reader-ai-summary-btn"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{aiBusy ? t('mobile.a3.reader.aiRunning') : t('mobile.a3.reader.aiSummary')}</span>
        </button>

        <button
          type="button"
          onClick={() =>
            void onUpdateSettings({
              readerFontFamily: settings.readerFontFamily === 'serif' ? 'sans' : 'serif',
            })
          }
          className={BTN}
          data-testid="reader-font-toggle"
        >
          <Type className="h-3.5 w-3.5" />
          <span>
            {settings.readerFontFamily === 'serif'
              ? t('mobile.a3.reader.fontSerif')
              : t('mobile.a3.reader.fontSans')}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            void onUpdateSettings({
              readerLineHeight: settings.readerLineHeight >= 1.9 ? 1.5 : settings.readerLineHeight + 0.2,
            })
          }
          className={BTN}
          data-testid="reader-line-height-toggle"
        >
          <span>
            {t('mobile.a3.reader.lineHeight')} {settings.readerLineHeight.toFixed(1)}
          </span>
        </button>

        {ttsAvailable ? (
          <button type="button" onClick={onStartTts} className={BTN} data-testid="reader-tts-btn">
            <Volume2 className="h-3.5 w-3.5" />
            <span>{t('mobile.a2.audio.listen')}</span>
          </button>
        ) : null}

        {podcast ? (
          <button type="button" onClick={onPlayPodcast} className={BTN} data-testid="reader-podcast-btn">
            <Headphones className="h-3.5 w-3.5" />
            <span>{t('mobile.a2.audio.playPodcast')}</span>
          </button>
        ) : null}

        <button
          type="button"
          onClick={onBookmark}
          className={cn(
            'gn-mobile-touch inline-flex items-center gap-1 rounded-full border px-3 text-xs font-medium',
            isBookmarked
              ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
              : 'border-[var(--rule-strong)] text-[var(--ink)]',
          )}
        >
          <Bookmark className={cn('h-3.5 w-3.5', isBookmarked && 'fill-current')} />
          <span>{isBookmarked ? t('mobile.reader.bookmarked') : t('mobile.reader.bookmark')}</span>
        </button>

        {article?.status === 'ready' ? (
          <button
            type="button"
            onClick={onPinOffline}
            className={cn(
              'gn-mobile-touch inline-flex items-center gap-1 rounded-full border px-3 text-xs font-medium',
              article.pinnedOffline
                ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                : 'border-[var(--rule-strong)] text-[var(--ink)]',
            )}
          >
            <Pin className="h-3.5 w-3.5" />
            <span>
              {article.pinnedOffline
                ? t('mobile.reader.pinnedOffline')
                : t('mobile.reader.pinOffline')}
            </span>
          </button>
        ) : null}

        <button type="button" onClick={onShare} className={BTN}>
          <Share2 className="h-3.5 w-3.5" />
          <span>{t('mobile.reader.share')}</span>
        </button>

        <button type="button" onClick={onOpenOriginal} className={BTN}>
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{t('mobile.reader.openOriginal')}</span>
        </button>
      </div>

      {translationsActive ? (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--rule)] pt-2">
          {(
            [
              { id: 'original', key: 'mobile.reader.showOriginal' },
              { id: 'bilingual', key: 'mobile.reader.showBilingual' },
              { id: 'translated', key: 'mobile.reader.showTranslatedOnly' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onSetDisplayMode(m.id)}
              className={cn(
                'gn-mobile-touch rounded-full border px-3 text-xs',
                displayMode === m.id
                  ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--canvas)]'
                  : 'border-[var(--rule)] text-[var(--muted)]',
              )}
            >
              {t(m.key)}
            </button>
          ))}
          <div className="ml-auto flex gap-1">
            {TARGET_LANGS.map((lang) => (
              <button
                key={lang.id}
                type="button"
                onClick={() => onTranslate(lang.id)}
                className={cn(
                  'gn-mobile-touch rounded border px-2 text-xs',
                  targetLang === lang.id
                    ? 'border-[var(--ink)] font-semibold text-[var(--ink)]'
                    : 'border-[var(--rule)] text-[var(--muted)]',
                )}
              >
                {lang.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </>
  )
}
