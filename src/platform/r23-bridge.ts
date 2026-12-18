import type { R23Bridge } from '../contracts/r23'

export function getR23Bridge(): R23Bridge | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { glassNewsDesktop?: { r23?: R23Bridge } }).glassNewsDesktop?.r23
}
