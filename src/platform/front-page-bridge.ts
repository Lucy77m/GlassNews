import type { FrontPageBridge } from '../contracts/front-page'

export function getFrontPageBridge(): FrontPageBridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { frontPage?: FrontPageBridge } }).glassNewsDesktop?.frontPage
}
