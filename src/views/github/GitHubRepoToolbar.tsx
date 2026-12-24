import { Languages, ListTree } from 'lucide-react'
import { EditorialButton } from '@/components/common/EditorialButton'
import { FilterChip } from '@/components/common/FilterChip'
import { MoreActions } from '@/components/common/MoreActions'
import { AddToDossierButton } from '@/components/dossier/AddToDossierButton'
import { useI18n } from '@/i18n/useI18n'

export type GitHubRepoTab = 'readme' | 'releases' | 'web'

interface GitHubRepoToolbarProps {
  repoName: string
  url: string
  tab: GitHubRepoTab
  stats: Intl.NumberFormat
  releaseCount?: number
  canOpenWeb: boolean
  readmeReady: boolean
  busy: boolean
  pending: boolean
  tocAvailable: boolean
  tocOpen: boolean
  bilingual: boolean
  translating: boolean
  onSwitchTab: (tab: GitHubRepoTab) => void
  onMenuOpenChange: (open: boolean) => void
  onToggleToc: () => void
  onTranslate: () => void
  onBrief: () => void
  onRefreshReadme: () => void
}

export function GitHubRepoToolbar({
  repoName, url, tab, stats, releaseCount, canOpenWeb, readmeReady, busy, pending,
  tocAvailable, tocOpen, bilingual, translating, onSwitchTab, onMenuOpenChange,
  onToggleToc, onTranslate, onBrief, onRefreshReadme,
}: GitHubRepoToolbarProps) {
  const { t } = useI18n()
  return (
    <div role="toolbar" aria-label={t('github.githubReadingTool')} className="gn-github-toolbar">
      <div role="group" aria-label={t('github.githubReadingMode')} className="flex min-w-0 max-w-full flex-wrap gap-1">
        <FilterChip pressed={tab === 'readme'} onClick={() => onSwitchTab('readme')}>{t('github.readmeIntensiveReading')}</FilterChip>
        <FilterChip pressed={tab === 'releases'} onClick={() => onSwitchTab('releases')}>
          Releases{releaseCount !== undefined ? ' (' + stats.format(releaseCount) + ')' : ''}
        </FilterChip>
        {canOpenWeb && <FilterChip pressed={tab === 'web'} onClick={() => onSwitchTab('web')}>{t('reader.webMode')}</FilterChip>}
      </div>
      <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
        <AddToDossierButton itemKind="note" entityId={repoName} title={repoName} url={url} compact />
        {tab === 'readme' && tocAvailable && (
          <button
            type="button"
            className="gn-reader-mini-btn"
            aria-label={t('github.readmeDirectory')}
            aria-expanded={tocOpen}
            title={t('github.readmeDirectory')}
            onClick={onToggleToc}
          >
            <ListTree size={14} aria-hidden />
          </button>
        )}
        {tab === 'readme' && <EditorialButton aria-pressed={bilingual} disabled={!readmeReady} icon={<Languages size={16} />}
          onClick={onTranslate} title={t('github.originalTextAndKeylessTranslation')}>
          {bilingual ? translating ? t('github.translating') : t('reader.bilingualShort') : t('github.freeBilingual')}
        </EditorialButton>}
        <MoreActions label={t('github.warehousemore')} onOpenChange={onMenuOpenChange}>
          <button type="button" disabled={busy || !readmeReady} onClick={onBrief}>{t('github.aiWarehouseQuickTour')}</button>
          <button type="button" disabled={pending} onClick={onRefreshReadme}>{t('github.refreshReadme')}</button>
        </MoreActions>
      </div>
    </div>
  )
}
