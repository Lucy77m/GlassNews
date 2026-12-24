import type { FrontPageBridge } from '../contracts/front-page'
import { getDesktopBridge } from './desktop-bridge'

export function getFrontPageBridge(): FrontPageBridge | undefined {
  return getDesktopBridge()?.frontPage
}
