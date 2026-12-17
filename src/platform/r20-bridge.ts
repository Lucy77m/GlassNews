import type { R20Bridge } from '../contracts/r20'

export function getR20Bridge(): R20Bridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { r20?: R20Bridge } }).glassNewsDesktop?.r20
}
