import type { DossierStatus } from '@/contracts/dossier'
import type { useI18n } from '@/i18n/useI18n'

export const DOSSIER_STATUSES = ['inbox', 'researching', 'drafting', 'published'] as const
export const DOSSIER_TABS = [
  ['materials', 'dossier.materialsTab'],
  ['creator', 'dossier.creatorTab'],
  ['cards', 'dossier.cardsTab'],
  ['citations', 'dossier.citationsTab'],
  ['check', 'dossier.checkTab'],
] as const
export type DossierSubTab = (typeof DOSSIER_TABS)[number][0]
const LABELS = {
  inbox: 'dossier.statusInbox', researching: 'dossier.statusResearching',
  drafting: 'dossier.statusDrafting', published: 'dossier.statusPublished',
} as const

export function dossierStatusLabel(t: ReturnType<typeof useI18n>['t'], status: DossierStatus) {
  return t(LABELS[status])
}
