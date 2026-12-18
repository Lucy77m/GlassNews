export const stability = typeof window === 'undefined' ? undefined : (window as Window & {glassNewsDesktop?:{stability?:import('@/contracts/r24').StabilityBridge}}).glassNewsDesktop?.stability
export const inSafeMode = stability?.state().safe ?? false
