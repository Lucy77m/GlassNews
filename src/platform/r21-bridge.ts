import type { R21Bridge } from '../contracts/r21'
import { getDesktopBridge } from './desktop-bridge'

export function getR21Bridge(): R21Bridge | undefined {
  return getDesktopBridge()?.r21
}
