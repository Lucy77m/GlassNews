import type { ProgressBridge } from '../contracts/progress'

export function getProgressBridge(): ProgressBridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { progress?: ProgressBridge } }).glassNewsDesktop?.progress
}
