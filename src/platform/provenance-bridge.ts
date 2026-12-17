import type { ProvenanceBridge } from '../contracts/provenance'

export function getProvenanceBridge(): ProvenanceBridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { provenance?: ProvenanceBridge } }).glassNewsDesktop?.provenance
}
