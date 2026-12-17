import { useRef } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { X } from 'lucide-react'
import { GlassCard } from '@/components/liquid-glass'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { getLightGlassCardOptics, type PaperThemeId } from '@/styles/palette'
import { EditorialButton } from '../common/EditorialButton'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'

type HelpGlossaryModalProps = {
  captureShortcutLabel: string
  paperTheme?: PaperThemeId
  exiting?: boolean
  onClose: () => void
}

const GLOSSARY_ITEMS = [
  {
    get term() { return tr('modals.zeroThresholdFreeRealTime') },
    get desc() { return tr('modals.thereIsNoNeedTo') },
  },
  {
    get term() { return tr('nav.channels') },
    get desc() { return tr('modals.viewTheCompleteListReal') },
  },
  {
    get term() { return tr('nav.github') },
    get desc() { return tr('modals.browseThePublicRepositoryList') },
  },
  {
    get term() { return tr('nav.watchlist') },
    get desc() { return tr('modals.trackSubsequentSnapshotChangesOf') },
  },
  {
    get term() { return tr('modals.temperatureDifferenceBetweenChinaAnd') },
    get desc() { return tr('modals.whenTheSameHotspotContains') },
  },
  {
    get term() { return tr('modals.aiResearchAndJudgmentPlatform') },
    get desc() { return tr('modals.afterConfiguringLocalOllamaOr') },
  },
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
            'flex max-h-[calc(100vh-84px)] w-[min(680px,92vw)] flex-col rounded-[var(--r-xl)] text-[var(--ink)]',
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
          <div ref={bodyScrollRef} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <section aria-label={t('modals.coreConcepts')}>
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('modals.coreConcepts')}</h3>
              <div className="mt-2.5 divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] px-4">
                {GLOSSARY_ITEMS.map((item) => (
                  <div key={item.term} className="py-3">
                    <div className="gn-ui font-semibold text-[var(--ink)]">{item.term}</div>
                    <p className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">
                      {item.desc}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section aria-label={t('modals.commonlyUsedShortcutKeys')}>
              <h3 className="gn-caption font-semibold text-[var(--ink-muted)]">{t('modals.commonlyUsedShortcutKeys')}</h3>
              <div className="mt-2.5 grid grid-cols-1 gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] p-3.5 sm:grid-cols-2">
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">{t('modals.switchBetweenFiveMainViews')}</span>
                  <kbd className="gn-kbd tabular-nums">1 2 3 4 5</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">{t('modals.localFullTextSearch2')}</span>
                  <kbd className="gn-kbd tabular-nums">{modKey} + K</kbd>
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
                  <span className="text-[var(--ink-muted)]">{t('tray.capture')}</span>
                  <kbd className="gn-kbd tabular-nums">{captureShortcutLabel}</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">{t('modals.turnSettingsOnOff')}</span>
                  <kbd className="gn-kbd tabular-nums">{modKey} + ,</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">{t('modals.collapseExpandLeftColumn')}</span>
                  <kbd className="gn-kbd tabular-nums">{modKey} + \</kbd>
                </div>
                <div className="flex items-center justify-between gap-2 gn-caption">
                  <span className="text-[var(--ink-muted)]">{t('modals.collapseExpandRightColumn')}</span>
                  <kbd className="gn-kbd tabular-nums">{isMac ? '⌘ ⇧ \\' : 'Ctrl + Shift + \\'}</kbd>
                </div>
              </div>
            </section>
          </div>
          <ScrollToTopButton scrollRef={bodyScrollRef} resetKey="glossary" />
          </div>

          <div className="flex items-center justify-between border-t border-[var(--rule)] px-6 py-3.5">
            <span className="gn-meta text-[var(--ink-subtle)]">{t('modals.dataCollectionsAndConfigurationsAre')}</span>
            <EditorialButton variant="primary" size="md" onClick={onClose}>{t('modals.knew')}</EditorialButton>
          </div>
        </GlassCard>
      </div>
    </dialog>
  )
}
