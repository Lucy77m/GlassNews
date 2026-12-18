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
import { mobile } from './mobile'
import { mobileA2 } from './mobile-a2'
import { mobileA3 } from './mobile-a3'
import { mobileA4 } from './mobile-a4'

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
  ...mobile,
  ...mobileA2,
  ...mobileA3,
  ...mobileA4,
} as const

export type I18nKey = keyof typeof zhCN
export type Messages = Record<I18nKey, string>
