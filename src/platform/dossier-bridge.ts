import type { DossierBridge } from '../contracts/dossier'

export function getDossierBridge(): DossierBridge | undefined {
  return (window as unknown as { glassNewsDesktop?: { dossier?: DossierBridge } }).glassNewsDesktop
    ?.dossier
}
