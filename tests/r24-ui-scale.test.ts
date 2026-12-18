import { describe, expect, it } from 'vitest'
import {
  DEFAULT_UI_SCALE,
  UI_SCALE_MAX,
  UI_SCALE_MIN,
  clampUiScaleForWidth,
  normalizeUiScale,
  uiScaleToZoomFactor,
} from '@/lib/ui-scale'

describe('normalizeUiScale', () => {
  it('clamps to 90–130 and snaps to step 5', () => {
    expect(normalizeUiScale(undefined)).toBe(DEFAULT_UI_SCALE)
    expect(normalizeUiScale('abc')).toBe(DEFAULT_UI_SCALE)
    expect(normalizeUiScale(100)).toBe(100)
    expect(normalizeUiScale(102)).toBe(100)
    expect(normalizeUiScale(103)).toBe(105)
    expect(normalizeUiScale(50)).toBe(UI_SCALE_MIN)
    expect(normalizeUiScale(999)).toBe(UI_SCALE_MAX)
  })
})

describe('clampUiScaleForWidth', () => {
  it('always allows zoom-out and 100% regardless of window width', () => {
    expect(clampUiScaleForWidth(90, 1180)).toBe(90)
    expect(clampUiScaleForWidth(100, 1180)).toBe(100)
    expect(clampUiScaleForWidth(100, 400)).toBe(100)
  })

  it('limits zoom-in on small windows to avoid horizontal overflow', () => {
    // 1160px content width < 1120*? -> zoom-in beyond 100 not permitted
    expect(clampUiScaleForWidth(130, 1160)).toBe(100)
    // 1440 content / 1120 ≈ 128.6 -> floor to 125
    expect(clampUiScaleForWidth(130, 1440)).toBe(125)
    // 1600 content -> 142 -> capped at 130
    expect(clampUiScaleForWidth(130, 1600)).toBe(130)
  })

  it('never clamps below the requested value', () => {
    expect(clampUiScaleForWidth(105, 1440)).toBe(105)
    expect(clampUiScaleForWidth(110, 1100)).toBe(100)
  })
})

describe('uiScaleToZoomFactor', () => {
  it('converts percent to Electron zoom factor', () => {
    expect(uiScaleToZoomFactor(100)).toBe(1)
    expect(uiScaleToZoomFactor(130)).toBeCloseTo(1.3, 5)
    expect(uiScaleToZoomFactor(90)).toBeCloseTo(0.9, 5)
  })
})
