import { getDesktopBridge } from './desktop-bridge'

export const stability = getDesktopBridge()?.stability
export const inSafeMode = stability?.state().safe ?? false
