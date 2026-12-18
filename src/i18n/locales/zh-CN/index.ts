import { r24 } from './r24'
import { r25 } from './r25'
import { common } from './common'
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

export const zhCN = {
  ...common,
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
} as const

export type I18nKey = keyof typeof zhCN
export type Messages = Record<I18nKey, string>
