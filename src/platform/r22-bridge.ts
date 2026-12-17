import type { R22Bridge } from '../contracts/r22'

export function getR22Bridge(): R22Bridge | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { glassNewsDesktop?: { r22?: R22Bridge } }).glassNewsDesktop?.r22
}
