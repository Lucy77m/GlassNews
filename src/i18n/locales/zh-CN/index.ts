import { common } from './common'
import { pulse } from './pulse'
import { channels } from './channels'
import { watchlist } from './watchlist'
import { github } from './github'
import { aiDesk } from './aiDesk'
import { settings } from './settings'
import { modals } from './modals'

export const zhCN = {
  ...common,
  ...pulse,
  ...channels,
  ...watchlist,
  ...github,
  ...aiDesk,
  ...settings,
  ...modals,
} as const

export type I18nKey = keyof typeof zhCN
export type Messages = Record<I18nKey, string>
