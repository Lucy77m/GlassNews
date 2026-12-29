import type { LibraryKind } from '@/contracts/library-match'
import type { I18nKey } from '@/i18n'

export const LIBRARY_KIND_LABELS: Record<LibraryKind, I18nKey> = {
  highlight: 'r36.kind.highlight',
  local_doc: 'r23.kind.localDoc',
  dossier: 'r23.kind.dossier',
  saved: 'r36.kind.saved',
}
