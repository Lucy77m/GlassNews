import type { R22Bridge } from '../contracts/r22'
import { getDesktopBridge } from './desktop-bridge'

export function getR22Bridge(): R22Bridge | undefined {
  return getDesktopBridge()?.r22
}
