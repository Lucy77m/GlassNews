import type { DossierBridge } from '../contracts/dossier'
import { getDesktopBridge } from './desktop-bridge'

export function getDossierBridge(): DossierBridge | undefined {
  return getDesktopBridge()?.dossier
}
