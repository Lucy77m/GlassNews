import type { R35Bridge } from '../contracts/r35'

export function getR35Bridge(): R35Bridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { r35?: R35Bridge } }).glassNewsDesktop?.r35
}
