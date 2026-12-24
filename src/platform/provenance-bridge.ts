import type { ProvenanceBridge } from '../contracts/provenance'
import { getDesktopBridge } from './desktop-bridge'

export function getProvenanceBridge(): ProvenanceBridge | undefined {
  return getDesktopBridge()?.provenance
}
