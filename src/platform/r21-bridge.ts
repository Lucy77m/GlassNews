import type { R21Bridge } from '../contracts/r21'

export function getR21Bridge(): R21Bridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { r21?: R21Bridge } }).glassNewsDesktop?.r21
}
