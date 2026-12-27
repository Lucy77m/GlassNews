import type { R34Bridge } from '../contracts/r34'

export function getR34Bridge(): R34Bridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { r34?: R34Bridge } }).glassNewsDesktop?.r34
}
