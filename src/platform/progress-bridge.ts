import type { ProgressBridge } from '../contracts/progress'
import { getDesktopBridge } from './desktop-bridge'

export function getProgressBridge(): ProgressBridge | undefined {
  return getDesktopBridge()?.progress
}
