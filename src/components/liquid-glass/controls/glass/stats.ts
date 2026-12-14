type View = {canvas:HTMLCanvasElement; renders:number; renderMs:number}
export function setActiveViews(views:ReadonlySet<View>){activeRuntimeViews=views}
let activeRuntimeViews: ReadonlySet<View> | null = null

export type GlassControlRuntimeStats = {
  activeControlCanvases: number
  totalRenders: number
  avgRenderMs: number
}

/** Read-only telemetry for mounted controls/* canvases without triggering lazy WebGL2 init. */
export function getGlassControlRuntimeStats(): GlassControlRuntimeStats {
  if (!activeRuntimeViews) {
    return { activeControlCanvases: 0, totalRenders: 0, avgRenderMs: 0 }
  }
  let activeControlCanvases = 0
  let totalRenders = 0
  let totalMs = 0
  for (const v of activeRuntimeViews) {
    if (v.canvas.closest('[data-background-hidden="true"]')) continue
    activeControlCanvases += 1
    totalRenders += v.renders
    totalMs += v.renderMs
  }
  return {
    activeControlCanvases,
    totalRenders,
    avgRenderMs: totalRenders > 0 ? Number((totalMs / totalRenders).toFixed(2)) : 0,
  }
}

