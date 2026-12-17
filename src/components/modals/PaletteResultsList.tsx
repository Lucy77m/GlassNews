import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useI18n } from '@/i18n/useI18n'
import type { CommandGroupId, CommandItem } from './usePaletteCommandItems'

export type PaletteGroupedSection = {
  groupId: CommandGroupId
  label: string
  entries: Array<{ item: CommandItem; index: number }>
}

export function PaletteResultsList({
  groupedSections,
  highlightedIdx,
  itemRefs,
  searchingLocal,
  searchFailed,
  filteredSearch,
  query,
  setHighlightedId,
}: {
  groupedSections: PaletteGroupedSection[]
  highlightedIdx: number
  itemRefs: { current: Array<HTMLButtonElement | null> }
  searchingLocal: boolean
  searchFailed: boolean
  filteredSearch: boolean
  query: string
  setHighlightedId: (id: string | null) => void
}) {
  const { t } = useI18n()
  return (
    <div
      role="listbox"
      id="command-results"
      aria-busy={searchingLocal}
      aria-label={t('modals.searchAndCommandResultLists')}
      className="gn-scroll-fade min-h-0 flex-1 overflow-y-auto px-2 py-2 pb-4"
    >
          {groupedSections.length === 0 ? (
            <div className="gn-caption px-4 py-10 text-center text-[var(--ink-subtle)]">
              {searchingLocal ? t('modals.retrievingLocalContent')
                : searchFailed ? t('modals.unableToRetrieveLocalContent')
                : !query.trim() ? t('modals.enterKeywordsToSearchWithin')
                : filteredSearch ? t('modals.thereAreNoMatchingResults')
                : t('modals.noLocalNewsBodyCache', { query })}
            </div>
          ) : (
            <div className="space-y-3">
              {groupedSections.map((section) => (
                <div key={section.groupId}>
                  <div className="gn-meta px-2.5 pb-1 font-medium text-[var(--ink-subtle)]">
                    {section.label}
                  </div>
                  <div className="space-y-0.5">
                    {section.entries.map(({ item, index }) => {
                      const highlighted = index === highlightedIdx
                      const Icon = item.icon
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            itemRefs.current[index] = el
                          }}
                          type="button"
                          role="option"
                          id={`command-${item.id}`}
                          tabIndex={-1}
                          aria-selected={highlighted}
                          onMouseMove={() => setHighlightedId(item.id)}
                          onClick={item.run}
                          className={cn(
                            'flex w-full cursor-pointer items-center justify-between gap-3 rounded-[var(--r-sm)] px-2.5 py-2 text-left transition-colors duration-100',
                            highlighted
                              ? 'bg-[var(--accent-soft)] text-[var(--ink)]'
                              : 'text-[var(--ink)] hover:bg-[var(--surface-tint)]',
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {item.themeSwatch ? (
                              <span
                                aria-hidden
                                className="flex size-5 shrink-0 items-center justify-center rounded-[5px] border border-[var(--rule-strong)]"
                                style={{ backgroundColor: item.themeSwatch.sheet }}
                              >
                                <span
                                  className="size-2.5 rounded-full"
                                  style={{ backgroundColor: item.themeSwatch.accent }}
                                />
                              </span>
                            ) : Icon ? (
                              <Icon
                                size={15}
                                className={cn(
                                  'shrink-0',
                                  highlighted || item.active
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--ink-muted)]',
                                )}
                                aria-hidden
                              />
                            ) : null}

                            <div className="min-w-0">
                              <div className="gn-ui flex items-center gap-2 truncate font-medium">
                                <span className="truncate">{item.label}</span>
                                {item.active && (
                                  <Check
                                    size={13}
                                    className="shrink-0 text-[var(--accent)]"
                                    aria-label={t('modals.currentItem')}
                                  />
                                )}
                              </div>
                              {item.subtitle && (
                                <div className="gn-meta truncate text-[var(--ink-subtle)]">
                                  {item.subtitle}
                                </div>
                              )}
                            </div>
                          </div>

                          {item.shortcut && (
                            <kbd className="gn-kbd shrink-0 tabular-nums">{item.shortcut}</kbd>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
    </div>
  )
}
