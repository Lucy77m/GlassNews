// 界面缩放纯逻辑（R24 · W5）
// 与平台无关、零依赖，可同时被渲染进程、主进程与单元测试复用。

export const UI_SCALE_MIN = 90
export const UI_SCALE_MAX = 130
export const UI_SCALE_STEP = 5
export const DEFAULT_UI_SCALE = 100

/**
 * 设计最小可用 CSS 宽度（1180×760 最小窗口减去窗口边框后的内容宽度约 1160，
 * 预留余量取 1120）。放大超过此界限会出现横向溢出，因而按窗口宽度动态钳制。
 */
export const UI_SCALE_MIN_CSS_WIDTH = 1120

/** 归一化到 90–130、步进 5 的合法档位。 */
export function normalizeUiScale(raw: unknown): number {
  const numeric = Number(raw)
  if (!Number.isFinite(numeric)) return DEFAULT_UI_SCALE
  const stepped = Math.round(numeric / UI_SCALE_STEP) * UI_SCALE_STEP
  return Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, stepped))
}

/**
 * 依据窗口内容宽度（DIP/CSS px，缩放=100% 时）钳制缩放：
 * 缩小（≤100%）永远安全；放大仅在有效 CSS 宽度 ≥ UI_SCALE_MIN_CSS_WIDTH 时允许。
 */
export function clampUiScaleForWidth(requested: number, contentWidthPx: number): number {
  const normalized = normalizeUiScale(requested)
  if (normalized <= DEFAULT_UI_SCALE) return normalized
  if (!Number.isFinite(contentWidthPx) || contentWidthPx <= 0) return DEFAULT_UI_SCALE
  const widthMax =
    Math.floor((contentWidthPx / UI_SCALE_MIN_CSS_WIDTH) * 100 / UI_SCALE_STEP) * UI_SCALE_STEP
  return Math.min(normalized, Math.max(DEFAULT_UI_SCALE, widthMax))
}

/** 将百分比档位转为 Electron setZoomFactor 的倍率。 */
export function uiScaleToZoomFactor(percent: number): number {
  return normalizeUiScale(percent) / 100
}
