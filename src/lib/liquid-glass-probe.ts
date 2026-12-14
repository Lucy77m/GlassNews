import { getGlassControlRuntimeStats } from '@/components/liquid-glass/controls/glass/runtime'

export type LiquidGlassProbe = {
  webgl2: boolean
  offscreenCanvas: boolean
  transferControl: boolean
  reducedMotion: boolean
  activeHosts: number
  fallbackHosts: number
  backgroundHiddenHosts: number
  controlCanvases: number
  controlRenders: number
  avgControlRenderMs: number
}

type StaticProbeCapabilities = {
  webgl2: boolean
  offscreenCanvas: boolean
  transferControl: boolean
}

let cachedCapabilities: StaticProbeCapabilities | null = null

function getStaticCapabilities(): StaticProbeCapabilities {
  if (cachedCapabilities) return cachedCapabilities

  const canvas = document.createElement('canvas')
  const offscreenCanvas = typeof OffscreenCanvas !== 'undefined'
  const transferControl = 'transferControlToOffscreen' in canvas
  let webgl2 = false

  try {
    const gl = canvas.getContext('webgl2')
    webgl2 = Boolean(gl)
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  } catch {
    webgl2 = false
  }

  cachedCapabilities = {
    webgl2,
    offscreenCanvas,
    transferControl,
  }
  return cachedCapabilities
}

export function resetProbeCapabilityCacheForTest(): void {
  cachedCapabilities = null
}

export function probeLiquidGlass(): LiquidGlassProbe {
  const caps = getStaticCapabilities()
  const allHosts = Array.from(document.querySelectorAll('[data-glass-host]'))
  const visibleHosts = allHosts.filter((el) => !el.closest('[data-background-hidden="true"]'))
  const fallbackHosts = visibleHosts.filter((el) => !el.hasAttribute('data-glass-ready')).length
  const controlStats = getGlassControlRuntimeStats()

  return {
    webgl2: caps.webgl2,
    offscreenCanvas: caps.offscreenCanvas,
    transferControl: caps.transferControl,
    reducedMotion:
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.motion === 'off',
    activeHosts: visibleHosts.length,
    fallbackHosts,
    backgroundHiddenHosts: allHosts.length - visibleHosts.length,
    controlCanvases: controlStats.activeControlCanvases,
    controlRenders: controlStats.totalRenders,
    avgControlRenderMs: controlStats.avgRenderMs,
  }
}
