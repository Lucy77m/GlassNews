import { r41 } from './r41'
import { r42 } from './r42'
import { r43 } from './r43'
import { r24 } from './r24'
import { r25 } from './r25'
import { r29 } from './r29'
import { common } from './common'
import { r30Editorial } from './r30-editorial'
import { r30ReaderImages } from './r30-reader-images'
import { r30CurationActions } from './r30-curation-actions'
import { r30SourceHealth } from './r30-source-health'
import { r30Copilot } from './r30-copilot'
import { pulse } from './pulse'
import { channels } from './channels'
import { watchlist } from './watchlist'
import { github } from './github'
import { aiDesk } from './aiDesk'
import { settings } from './settings'
import { modals } from './modals'
import { dossier } from './dossier'
import { r20 } from './r20'
import { r21 } from './r21'
import { r22 } from './r22'
import { r23 } from './r23'
import { mobile } from './mobile'
import { mobileA2 } from './mobile-a2'
import { mobileA3 } from './mobile-a3'
import { mobileA4 } from './mobile-a4'
import { mobileA5Info } from './mobile-a5-info'
import { mobileA5Feedback } from './mobile-a5-feedback'
import { mobileA5Update } from './mobile-a5-update'
import { r30Drop } from './r30-drop'
import { r30CurationSettings } from './r30-curation-settings'
import { r30Reading } from './r30-reading'
import { r31 } from './r31'
import { r33 } from './r33'
import { r34 } from './r34'
import { r35 } from './r35'
import { r36 } from './r36'
import { r37 } from './r37'
import { r40 } from './r40'

export const zhCN = {
  ...common,
  ...r30Editorial,
  ...r30ReaderImages,
  ...r30CurationActions,
  ...r30SourceHealth,
  ...r30Copilot,
  ...pulse,
  ...channels,
  ...watchlist,
  ...github,
  ...aiDesk,
  ...settings,
  ...modals,
  ...dossier,
  ...r20,
  ...r21,
  ...r22,
  ...r23,
  ...r24,
  ...r25,
  ...r29,
  ...mobile,
  ...mobileA2,
  ...mobileA3,
  ...mobileA4,
  ...mobileA5Info,
  ...mobileA5Feedback,
  ...mobileA5Update,
  ...r30Drop,
  ...r30CurationSettings,
  ...r30Reading,
  ...r31,
  ...r33,
  ...r34,
  ...r35,
  ...r36,
  ...r37,
  ...r40,
  ...r41,
  ...r42,
  ...r43,
} as const

export type I18nKey = keyof typeof zhCN
export type Messages = Record<I18nKey, string>
