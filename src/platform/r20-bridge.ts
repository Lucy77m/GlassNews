import type { R20Bridge } from '../contracts/r20'
import { getDesktopBridge } from './desktop-bridge'

export function getR20Bridge(): R20Bridge | undefined {
  return getDesktopBridge()?.r20
}
