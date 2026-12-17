import { useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { X } from 'lucide-react'
import { GlassCard } from '@/components/liquid-glass'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { getLightGlassCardOptics, type PaperThemeId } from '@/styles/palette'
import { EditorialButton } from '../common/EditorialButton'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'

type HelpGlossaryModalProps = {
  captureShortcutLabel: string
  paperTheme?: PaperThemeId
  exiting?: boolean
  onClose: () => void
}

const GLOSSARY_R23: Array<{ termKey: I18nKey; descKey: I18nKey }> = [
  { termKey: 'r23.glossary.frontPageTitle', descKey: 'r23.glossary.frontPageDesc' },
  { termKey: 'r23.glossary.reportDiffTitle', descKey: 'r23.glossary.reportDiffDesc' },
  { termKey: 'r23.glossary.provenanceTitle', descKey: 'r23.glossary.provenanceDesc' },
  { termKey: 'r23.glossary.rumorsTitle', descKey: 'r23.glossary.rumorsDesc' },
  { termKey: 'r23.glossary.dossiersTitle', descKey: 'r23.glossary.dossiersDesc' },
  { termKey: 'r23.glossary.readerDeckTitle', descKey: 'r23.glossary.readerDeckDesc' },
  { termKey: 'r23.glossary.watchesTitle', descKey: 'r23.glossary.watchesDesc' },
  { termKey: 'r23.glossary.localSyncTitle', descKey: 'r23.glossary.localSyncDesc' },
  { termKey: 'r23.glossary.commentsTitle', descKey: 'r23.glossary.commentsDesc' },
  { termKey: 'r23.glossary.entityArchiveTitle', descKey: 'r23.glossary.entityArchiveDesc' },
  { termKey: 'r23.glossary.deepLinkTitle', descKey: 'r23.glossary.deepLinkDesc' },
  { termKey: 'r23.glossary.historyTitle', descKey: 'r23.glossary.historyDesc' },
]

const GLOSSARY_CORE: Array<{ termKey: I18nKey; descKey: I18nKey }> = [
  { termKey: 'modals.zeroThresholdFreeRealTime', descKey: 'modals.thereIsNoNeedTo' },
  { termKey: 'nav.channels', descKey: 'modals.viewTheCompleteListReal' },
  { termKey: 'nav.github', descKey: 'modals.browseThePublicRepositoryList' },
  { termKey: 'nav.watchlist', descKey: 'modals.trackSubsequentSnapshotChangesOf' },
  { termKey: 'modals.temperatureDifferenceBetweenChinaAnd', descKey: 'modals.whenTheSameHotspotContains' },
  { termKey: 'modals.aiResearchAndJudgmentPlatform', descKey: 'modals.afterConfiguringLocalOllamaOr' },
]

export function HelpGlossaryModal({
  captureShortcutLabel,
  paperTheme = 'studio-white',
  exiting = false,
  onClose,
}: HelpGlossaryModalProps) {
  const { t } = useI18n()
  const cardRef = useRef<HTMLDivElement>(null)
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)
  useDialogFocus(cardRef, onClose, !exiting)

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const modKey = isMac ? '⌘' : 'Ctrl'
  const shiftKey = isMac ? '⇧' : 'Shift'

  const renderGlossary = (items: Array<{ termKey: I18nKey; descKey: I18nKey }>) => (
    <div className="mt-2.5 divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] px-4">
      {items.map((item) => (
        <div key={item.termKey} className="py-3">
          <div className="gn-ui font-semibold text-[var(--ink)]">{t(item.termKey)}</div>
          <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">{t(item.descKey)}</p>
        </div>
      ))}
    </div>
  )

  return (
    <dialog open
      className={cn(
        'fixed inset-0 z-50 m-0 flex h-full w-full max-h-none max-w-none items-center justify-center border-0 bg-[var(--scrim)] px-6 pt-[56px] pb-6 backdrop-blur-[4px]',
        exiting ? 'animate-scrim-out pointer-events-none' : 'animate-scrim-in',
      )}
      aria-modal="true"
      aria-label={t('modals.instructionsForUseAndTerminology')}
    >
      <button type="button" tabIndex={-1} aria-label={t('common.close')} onClick={onClose} className="absolute inset-0 cursor-default" />
      <div ref={cardRef} className="relative">
        <GlassCard
          tint={0.78}
          blur={10}
          optics={getLightGlassCardOptics(paperTheme)}
          className={cn(
            'flex max-h-[calc(100vh-84px)] w-[min(720px,92vw)] flex-col rounded-[var(--r-xl)] text-[var(--ink)]',
            exiting ? 'animate-modal-out' : 'animate-modal-in',
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] px-6 py-4">
            <div>
              <div className="gn-meta font-medium text-[var(--ink-subtle)]">{t('modals.userGuide')}</div>
              <h2 className="font-editorial gn-section-title mt-0.5 font-semibold text-[var(--ink)]">{t('modals.instructionsForUseAndTerminology')}</h2>
            </div>

            <button
              type="button"
              data-autofocus
              aria-label={t('modals.closeInstructions')}
              onClick={onClose}
              className="gn-icon-btn size-8"
            >
              <X size={16} />
            </button>
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={bodyScrollRef} className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            <section aria-label={t('r23.help.coreConcepts')}>
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('r23.help.coreConcepts')}</h3>
              {renderGlossary(GLOSSARY_R23)}
            </section>

            <section aria-label={t('modals.coreConcepts')}>
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('modals.coreConcepts')}</h3>
              {renderGlossary(GLOSSARY_CORE)}
            </section>

            <section aria-label={t('r23.help.shortcutGroups')}>
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('r23.help.shortcutGroups')}</h3>
              <div className="mt-2.5 space-y-3">
                <div aria-label={t('r23.help.groupNavigation')} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] p-3.5">
                  <div className="gn-meta mb-2 font-semibold text-[var(--ink-subtle)]">{t('r23.help.groupNavigation')}</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('modals.switchBetweenFiveMainViews')}</span>
                      <kbd className="gn-kbd tabular-nums">1 2 3 4 5</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('modals.localFullTextSearch2')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + K</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.sidebar')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + \</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.rightRail')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + {shiftKey} + \</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.focus')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + {shiftKey} + F</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.briefing')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + {shiftKey} + B</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.settings')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + ,</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.help')}</span>
                      <kbd className="gn-kbd tabular-nums">?</kbd>
                    </div>
                  </div>
                </div>

                <div aria-label={t('r23.help.groupSearchReading')} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] p-3.5">
                  <div className="gn-meta mb-2 font-semibold text-[var(--ink-subtle)]">{t('r23.help.groupSearchReading')}</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.find')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + F</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('modals.cutTheListIntoStrips')}</span>
                      <kbd className="gn-kbd tabular-nums">J / K</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('modals.openTheOriginalTextIn')}</span>
                      <kbd className="gn-kbd tabular-nums">O</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('modals.favoritesUnfavorites')}</span>
                      <kbd className="gn-kbd tabular-nums">S</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.readToggle')}</span>
                      <kbd className="gn-kbd tabular-nums">M</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.closeTab')}</span>
                      <kbd className="gn-kbd tabular-nums">{modKey} + W</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.scrollTop')}</span>
                      <kbd className="gn-kbd tabular-nums">g g</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.homeKey')}</span>
                      <kbd className="gn-kbd tabular-nums">Home</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.scrollBottom')}</span>
                      <kbd className="gn-kbd tabular-nums">Shift + G</kbd>
                    </div>
                  </div>
                </div>

                <div aria-label={t('r23.help.groupFeedReading')} className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] p-3.5">
                  <div className="gn-meta mb-2 font-semibold text-[var(--ink-subtle)]">{t('r23.help.groupFeedReading')}</div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('r23.keys.discussions')}</span>
                      <kbd className="gn-kbd tabular-nums">C</kbd>
                    </div>
                    <div className="flex items-center justify-between gap-2 gn-caption">
                      <span className="text-[var(--ink-muted)]">{t('tray.capture')}</span>
                      <kbd className="gn-kbd tabular-nums">{captureShortcutLabel}</kbd>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          </div>
          <ScrollToTopButton scrollRef={bodyScrollRef} resetKey="glossary" />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] px-6 py-3.5">
            <span className="gn-meta text-[var(--ink-subtle)]">{t('r23.help.footer')}</span>
            <EditorialButton variant="primary" size="md" onClick={onClose}>{t('modals.knew')}</EditorialButton>
          </div>
        </GlassCard>
      </div>
    </dialog>
  )
}
