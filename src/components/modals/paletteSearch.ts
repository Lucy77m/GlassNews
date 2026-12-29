import { hitSection } from './paletteSections'
import { PLATFORM_META } from '@/lib/format'
import { FileSearch } from 'lucide-react'
import type { Platform } from '@/contracts/glassnews'
import { asLibraryKind } from '@/contracts/library-match'
import type { SearchDocKind } from '@/contracts/r8'
import { platformName } from '@/lib/format'
import { selectBodyFindTerm } from '@/lib/library-passage-jump'
import { requestPulseViewMode, requestWeeklyReview } from '@/lib/pulse-view-intent'
import { requestWatchlistSavedView } from '@/lib/watchlist-intent'
import { tr } from '@/i18n/runtime'
import { useI18n } from '@/i18n/useI18n'
import { type CommandItem, type PaletteCommandItemOptions } from './palette-types'

const KIND_LABELS: Record<SearchDocKind, string> = {
  get topic() { return tr('modals.hotTopics') },
  get source() { return tr('modals.sourceEntry') },
  get article() { return tr('modals.textCache') },
  get saved() { return tr('common.collectArticles') },
  get highlight() { return tr('common.highlightExcerpt') },
  github: 'GitHub',
  get debate() { return tr('modals.collisionOfOpinions') },
  get dossier() { return tr('r23.kind.dossier') },
  get rumor() { return tr('r23.kind.rumor') },
  get weekly_review() { return tr('r23.kind.weeklyReview') },
  get directory() { return tr('r23.kind.directory') },
  get comment() { return tr('r23.kind.comment') },
  get local_doc() { return tr('r23.kind.localDoc') },
  get reading_history() { return tr('r23.kind.readingHistory') },
}
export function paletteSearch(options: PaletteCommandItemOptions, t: ReturnType<typeof useI18n>['t']): CommandItem[] {
  const {
    query,
    searchResult,
    onSelectReading,
    onSelectDebate,
    onSelectCluster,
    onSelectSource,
    onSelectView,
    onOpenBriefing,
    onOpenSettings,
    onOpenSettingsSection,
    onSelectDossier,
    onSelectLocalDoc,
    onClose,
    setHighlightedId,
    setPreview,
  } = options
  const trimmedQuery = query.trim()
  const hits = searchResult?.hits ?? []
  const searchItems: CommandItem[] = trimmedQuery
    ? hits.map((hit) => {
        const libraryKind = hit.libraryMatches && asLibraryKind(hit.kind)
        const kindLabel = KIND_LABELS[hit.kind]
        const sourceText =
          hit.sourceLabel ||
          (hit.platform ? platformName(hit.platform as Platform) : kindLabel)
        const prefix = hit.matchedTranslation
          ? t('modals.hitTranslation', { kindLabel })
          : sourceText !== kindLabel
            ? `${kindLabel} · ${sourceText}`
            : kindLabel
        return {
          id: `search-${hit.docId}`,
          group: 'search',
          section: hitSection[hit.kind],
          platform: hit.platform && Object.hasOwn(PLATFORM_META, hit.platform) ? hit.platform as Platform : undefined,
          sourceLabel: hit.sourceLabel,
          jump: hit.kind === 'topic' || hit.kind === 'source'
            ? { kind: hit.kind, topicId: hit.kind === 'topic' ? hit.entityId : hit.topicId, url: hit.url }
            : undefined,
          label: hit.title,
          ...(libraryKind && hit.libraryMatches ? {
            library: { kind: libraryKind, matches: hit.libraryMatches, snippet: hit.snippet },
          } : {}),
          subtitle: hit.snippet ? `${prefix} · ${hit.snippet}` : prefix,
          keywords: `${trimmedQuery} ${hit.title} ${hit.snippet}`,
          icon: FileSearch,
          run: async () => {
            const standalone = hit.kind === 'source' && (!hit.url || !hit.platform || hit.platform === 'manual')
            if (hit.kind === 'article' || standalone) {
              setHighlightedId(`search-${hit.docId}`)
              setPreview(hit)
              return
            }
            if (hit.kind === 'topic') {
              await onSelectCluster(hit.entityId)
              onSelectView('realtime')
            } else if (hit.kind === 'github') {
              sessionStorage.setItem('gn-search-repo', hit.entityId)
              window.dispatchEvent(new Event('gn-search-repo'))
              onSelectView('github')
            } else if (hit.kind === 'debate') {
              onSelectDebate(hit.docId.slice('debate:'.length))
            } else if (hit.kind === 'saved' || hit.kind === 'highlight') {
              onSelectReading(hit.kind === 'saved' ? 'saved' : 'highlights', hit.entityId, hit.url ?? '')
            } else if (hit.kind === 'dossier') {
              if (onSelectDossier) {
                onSelectDossier(hit.entityId)
              } else {
                onSelectView('watchlist')
              }
            } else if (hit.kind === 'rumor') {
              requestPulseViewMode('rumors', onSelectView)
            } else if (hit.kind === 'weekly_review') {
              if (onOpenBriefing) requestWeeklyReview(onOpenBriefing)
              else if (onOpenSettingsSection) onOpenSettingsSection('automation')
            } else if (hit.kind === 'directory') {
              if (onOpenSettingsSection) onOpenSettingsSection('sources')
              else onOpenSettings()
            } else if (hit.kind === 'comment') {
              if (hit.url && onSelectSource) {
                onSelectSource({
                  url: hit.url,
                  title: hit.title,
                  platform: hit.platform as Platform | undefined,
                  sourceLabel: hit.sourceLabel,
                })
              } else if (hit.entityId) {
                await onSelectCluster(hit.entityId)
                onSelectView('realtime')
              }
            } else if (hit.kind === 'local_doc') {
              const findTerm = selectBodyFindTerm(hit.libraryMatches)
              if (onSelectLocalDoc) onSelectLocalDoc(hit.entityId, hit.url, findTerm)
              else if (hit.url && onSelectSource) {
                onSelectSource({
                  url: hit.url,
                  title: hit.title,
                  sourceLabel: hit.sourceLabel,
                  platform: hit.platform as Platform | undefined,
                })
              }
            } else if (hit.kind === 'reading_history') {
              if (hit.url && onSelectSource) {
                onSelectSource({
                  url: hit.url,
                  title: hit.title,
                  sourceLabel: hit.sourceLabel,
                  platform: hit.platform as Platform | undefined,
                })
              } else {
                requestWatchlistSavedView('history')
                onSelectView('watchlist')
              }
            } else if (hit.url && onSelectSource) {
              onSelectSource({
                url: hit.url,
                title: hit.title,
                topicId: hit.topicId,
                platform: hit.platform as Platform | undefined,
                sourceLabel: hit.sourceLabel,
              })
            }
            onClose()
          },
        }
      })
    : []

  return searchItems
}
