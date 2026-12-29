import type { R37Bridge } from '../contracts/r37'

export function getR37Bridge(): R37Bridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { r37?: R37Bridge } }).glassNewsDesktop?.r37
}
