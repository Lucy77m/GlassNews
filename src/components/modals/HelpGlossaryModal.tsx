import { FilterChip } from '@/components/common/FilterChip'
import { useRef, useState } from 'react'
import { ScrollToTopButton } from '@/components/common/ScrollToTopButton'
import { Search, X } from 'lucide-react'
import { GlassCard } from '@/components/liquid-glass'
import { useDialogFocus } from '@/lib/use-dialog-focus'
import { cn } from '@/lib/utils'
import { deskOptics } from '@/styles/desk-papers'
import type { PaperThemeId } from '@/styles/palette'
import { EditorialButton } from '../common/EditorialButton'
import type { I18nKey } from '@/i18n'
import { useI18n } from '@/i18n/useI18n'
import { isWindowsEditorialMenu } from '@/lib/editorial-context-menu'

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

function normalizeHelpText(value: string) {
  return value.normalize('NFKC').toLowerCase().trim().replace(/\s*([+/])\s*/g, '$1').replace(/\s+/g, ' ')
}

export function HelpGlossaryModal({
  captureShortcutLabel,
  paperTheme = 'studio-white',
  exiting = false,
  onClose,
}: HelpGlossaryModalProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const bodyScrollRef = useRef<HTMLDivElement | null>(null)
  useDialogFocus(cardRef, onClose, !exiting)

  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const windowsReadingFlow = isWindowsEditorialMenu()
  const modKey = isMac ? '⌘' : 'Ctrl'
  const shiftKey = isMac ? '⇧' : 'Shift'

  const tokens = normalizeHelpText(query).split(' ').filter(Boolean)
  const matches = (...parts: string[]) => {
    const text = normalizeHelpText(parts.join(' '))
    return tokens.every(token => text.includes(token))
  }
  const glossarySections = [
    { id: 'help-reading', title: t('r23.help.coreConcepts'), items: GLOSSARY_R23 },
    { id: 'help-concepts', title: t('modals.coreConcepts'), items: GLOSSARY_CORE },
  ].map(section => ({
    id: section.id,
    title: section.title,
    items: section.items.map(item => ({ id: item.termKey, term: t(item.termKey), description: t(item.descKey) }))
      .filter(item => matches(section.title, item.term, item.description)),
  })).filter(section => section.items.length > 0)
  const shortcutTitle = t('r23.help.shortcutGroups')
  const shortcutGroups = [
    { id: 'navigation', title: t('r23.help.groupNavigation'), rows: [
      { label: t('modals.switchBetweenFiveMainViews'), keys: '1 2 3 4 5' },
      { label: t('modals.localFullTextSearch2'), keys: modKey + ' + K' },
      { label: t('r23.keys.sidebar'), keys: modKey + ' + \\' },
      { label: t('r23.keys.rightRail'), keys: modKey + ' + ' + shiftKey + ' + \\' },
      { label: t('r23.keys.focus'), keys: modKey + ' + ' + shiftKey + ' + F' },
      { label: t('r23.keys.briefing'), keys: modKey + ' + ' + shiftKey + ' + B' },
      { label: t('r23.keys.settings'), keys: modKey + ' + ,' },
      { label: t('r23.keys.help'), keys: '?' },
    ] },
    { id: 'reading', title: t('r23.help.groupSearchReading'), rows: [
      { label: t('r23.keys.find'), keys: modKey + ' + F' },
      { label: t(windowsReadingFlow ? 'r30.reading.keyCursor' : 'modals.cutTheListIntoStrips'), keys: 'J / K' },
      ...(windowsReadingFlow ? [
        { label: t('r30.reading.keyOpen'), keys: 'Enter' },
        { label: t('r30.reading.keyBilingual'), keys: 'T' },
        { label: t('r30.reading.keyFollow'), keys: 'W' },
        { label: t('r30.reading.keyDossier'), keys: 'D' },
        { label: t('r30.reading.keyTabs'), keys: '[ / ]' },
        { label: t('r30.reading.keyBack'), keys: 'Esc' },
      ] : []),
      { label: t('modals.openTheOriginalTextIn'), keys: 'O' },
      { label: t('modals.favoritesUnfavorites'), keys: 'S' },
      { label: t('r23.keys.readToggle'), keys: 'M' },
      { label: t('r23.keys.closeTab'), keys: modKey + ' + W' },
      { label: t('r23.keys.scrollTop'), keys: 'g g' },
      { label: t('r23.keys.homeKey'), keys: 'Home' },
      { label: t('r23.keys.scrollBottom'), keys: 'Shift + G' },
    ] },
    { id: 'copilot', title: t('r23.help.groupFeedReading'), rows: [
      { label: t('r23.keys.discussions'), keys: 'C' },
      { label: t('tray.capture'), keys: captureShortcutLabel },
    ] },
  ].map(group => ({
    ...group, rows: group.rows.filter(row => matches(shortcutTitle, group.title, row.label, row.keys)),
  })).filter(group => group.rows.length > 0)
  const directory = [
    ...glossarySections.map(({ id, title }) => ({ id, title })),
    ...(shortcutGroups.length ? [{ id: 'help-shortcuts', title: shortcutTitle }] : []),
  ]

  function filterHelp(value: string) {
    setQuery(value)
    if (bodyScrollRef.current) bodyScrollRef.current.scrollTop = 0
  }

  function jumpToSection(id: string) {
    const body = bodyScrollRef.current
    const heading = body?.querySelector<HTMLElement>('#' + id)
    if (!body || !heading) return
    // Scroll only the internal pane; leave the workspace position and URL untouched.
    body.scrollTop = Math.max(0, body.scrollTop + heading.getBoundingClientRect().top - body.getBoundingClientRect().top - 12)
    heading.focus({ preventScroll: true })
  }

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
          optics={deskOptics(paperTheme)}
          className={cn(
            'gn-modal-frame',
            'flex max-h-[calc(100vh-84px)] w-[min(720px,92vw)] flex-col rounded-[var(--r-xl)] text-[var(--ink)]',
            exiting ? 'animate-modal-out' : 'animate-modal-in',
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-[var(--rule)] px-6 py-4">
            <div>
              <div className="gn-meta font-medium text-[var(--ink-muted)]">{t('modals.userGuide')}</div>
              <h2 className="font-editorial gn-section-title mt-0.5 font-semibold text-[var(--ink)]">{t('modals.instructionsForUseAndTerminology')}</h2>
            </div>

            <EditorialButton
              type="button"
              aria-label={t('modals.closeInstructions')}
              onClick={onClose}
              variant="icon" className="size-8"
            >
              <X size={16} />
            </EditorialButton>
          </div>

          <div className="shrink-0 space-y-2 border-b border-[var(--rule)] px-6 py-3">
            <search aria-label={t('modals.helpSearchLabel')}
              className="gn-focus-frame flex min-w-0 items-center gap-2 rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface)] px-3 py-2">
              <Search size={14} className="shrink-0 text-[var(--ink-muted)]" aria-hidden="true" />
              <input
                ref={searchRef}
                type="text"
                inputMode="search"
                data-autofocus
                autoComplete="off"
                value={query}
                aria-label={t('modals.helpSearchLabel')}
                placeholder={t('modals.helpSearchPlaceholder')}
                onChange={event => filterHelp(event.currentTarget.value)}
                className="gn-caption min-w-0 flex-1 bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
              />
              {query.length > 0 && (
                <EditorialButton type="button" variant="icon" className="size-6 shrink-0" aria-label={t('r23.settings.clearSearch')}
                  onClick={() => { filterHelp(''); searchRef.current?.focus() }}><X size={14} aria-hidden="true" /></EditorialButton>
              )}
            </search>
            {directory.length > 0 && (
              <nav aria-label={t('modals.helpDirectory')} className="flex flex-wrap gap-1.5">
                {directory.map(item => (
                  <FilterChip key={item.id}  aria-controls={item.id}
                    onClick={() => jumpToSection(item.id)}>{item.title}</FilterChip>
                ))}
              </nav>
            )}
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col">
            <div ref={bodyScrollRef} className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              <p role="status" className={directory.length ? 'sr-only' : 'gn-body py-8 text-center text-[var(--ink-muted)]'}>
                {directory.length === 0 ? t('modals.helpNoMatches') : ''}
              </p>
              {glossarySections.map(section => (
                <section key={section.id} aria-labelledby={section.id}>
                  <h3 id={section.id} tabIndex={-1} className="gn-caption font-semibold text-[var(--ink-muted)]">{section.title}</h3>
                  <dl className="mt-2.5 divide-y divide-[var(--rule)] rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] px-4">
                    {section.items.map(item => (
                      <div key={item.id} className="py-3">
                        <dt className="gn-ui font-semibold text-[var(--ink)]">{item.term}</dt>
                        <dd className="gn-caption mt-1 leading-[1.6] text-[var(--ink-muted)]">{item.description}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
              {shortcutGroups.length > 0 && (
                <section aria-labelledby="help-shortcuts">
                  <h3 id="help-shortcuts" tabIndex={-1} className="gn-caption font-semibold text-[var(--ink-muted)]">{shortcutTitle}</h3>
                  <div className="mt-2.5 space-y-3">
                    {shortcutGroups.map(group => (
                      <section key={group.id} aria-labelledby={'help-shortcuts-' + group.id}
                        className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-elevated)] p-3.5">
                        <h4 id={'help-shortcuts-' + group.id} className="gn-meta mb-2 font-semibold text-[var(--ink-muted)]">{group.title}</h4>
                        <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {group.rows.map(row => (
                            <div key={row.label + row.keys} className="flex min-w-0 items-center justify-between gap-2 gn-caption">
                              <dt className="min-w-0 text-[var(--ink-muted)]">{row.label}</dt>
                              <dd className="shrink-0"><kbd className="gn-kbd tabular-nums">{row.keys}</kbd></dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    ))}
                  </div>
                </section>
              )}
            </div>
            <ScrollToTopButton scrollRef={bodyScrollRef} resetKey={query || 'glossary'} />
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--rule)] px-6 py-3.5">
            <span className="gn-meta text-[var(--ink-muted)]">{t('r23.help.footer')}</span>
            <EditorialButton variant="primary" size="md" onClick={onClose}>{t('modals.knew')}</EditorialButton>
          </div>
        </GlassCard>
      </div>
    </dialog>
  )
}
