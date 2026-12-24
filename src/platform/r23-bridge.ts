import type { R23Bridge } from '../contracts/r23'
import { getDesktopBridge } from './desktop-bridge'

export function getR23Bridge(): R23Bridge | undefined {
  return getDesktopBridge()?.r23
}
