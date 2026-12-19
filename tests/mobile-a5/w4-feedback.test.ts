import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mobileA5Feedback as en } from '@/i18n/locales/en-US/mobile-a5-feedback'
import { mobileA5Feedback as ja } from '@/i18n/locales/ja-JP/mobile-a5-feedback'
import { mobileA5Feedback as ko } from '@/i18n/locales/ko-KR/mobile-a5-feedback'
import { mobileA5Feedback as zh } from '@/i18n/locales/zh-CN/mobile-a5-feedback'
import {
  formatWebFeedbackDiagnostics,
  MOBILE_FEEDBACK_ISSUES_URL,
  reportMobileFeedback,
} from '@/mobile/native/mobile-feedback'
import { MobileFeedbackAction } from '@/mobile/views/MobileFeedbackAction'

const mock = vi.hoisted(() => ({
  isNativePlatform: vi.fn(),
  getPlatform: vi.fn(),
  isPluginAvailable: vi.fn(),
  reportFeedback: vi.fn(),
  getMobileWebBuildVersion: vi.fn(),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: mock.isNativePlatform,
    getPlatform: mock.getPlatform,
    isPluginAvailable: mock.isPluginAvailable,
  },
}))
vi.mock('@/mobile/native/app-shortcut-bridge', () => ({
  GlassNewsAppShortcuts: { reportFeedback: mock.reportFeedback },
}))
vi.mock('@/mobile/native/mobile-build-info', () => ({
  getMobileWebBuildVersion: mock.getMobileWebBuildVersion,
}))

const safeText = 'GlassNews Mobile diagnostics\nPlatform: Web\nApp version: 0.1.1'

function browserFixture() {
  const order: string[] = []
  const fetch = vi.fn().mockRejectedValue(new Error('Unexpected network request'))
  const sendBeacon = vi.fn()
  const writeText = vi.fn(async (_text: string) => { order.push('clipboard') })
  const link = { href: '', rel: '', referrerPolicy: '', target: '', click: vi.fn(() => order.push('link')) }
  const createElement = vi.fn(() => link)
  vi.stubGlobal('document', { createElement })
  vi.stubGlobal('navigator', { clipboard: { writeText }, sendBeacon })
  vi.stubGlobal('fetch', fetch)
  return { order, fetch, sendBeacon, writeText, link, createElement }
}

beforeEach(() => {
  vi.resetAllMocks()
  mock.isNativePlatform.mockReturnValue(false)
  mock.getMobileWebBuildVersion.mockReturnValue('0.1.1')
})
afterEach(() => vi.unstubAllGlobals())

describe('A5 W4 feedback closed diagnostic schema and one-way user handoff', () => {
  it('produces controlled release information and never reads arbitrary values', () => {
    expect(formatWebFeedbackDiagnostics('0.1.1')).toBe(safeText)
    const sideEffect = vi.fn()
    for (const value of [
      null, undefined, 'not a release', '0.1.1\n', '01.0.0', '3.0.19-rc1',
      'fixture-secret', 'https://webdav.example.invalid/private', 'device-fixture-42',
      { toString: sideEffect, device: 'device-fixture-42' },
    ]) {
      expect(formatWebFeedbackDiagnostics(value)).toBe(
        'GlassNews Mobile diagnostics\nPlatform: Web\nApp version: unknown',
      )
    }
    expect(sideEffect).not.toHaveBeenCalled()
  })

  it('does not copy, open, read build inputs or contact a service when first rendered', () => {
    const browser = browserFixture()
    const markup = renderToStaticMarkup(createElement(MobileFeedbackAction, { t: (key) => key }))
    expect(markup).toContain('mobile.a5.feedback.action')
    expect(browser.writeText).not.toHaveBeenCalled()
    expect(browser.createElement).not.toHaveBeenCalled()
    expect(browser.fetch).not.toHaveBeenCalled()
    expect(browser.sendBeacon).not.toHaveBeenCalled()
    expect(mock.getMobileWebBuildVersion).not.toHaveBeenCalled()
    expect(mock.reportFeedback).not.toHaveBeenCalled()
  })

  it('copies first, then hands off only the exact public HTTPS Issues URL without report data or a referrer', async () => {
    const browser = browserFixture()
    expect(await reportMobileFeedback()).toBe('opened')
    expect(browser.writeText).toHaveBeenCalledExactlyOnceWith(safeText)
    expect(browser.order).toEqual(['clipboard', 'link'])
    expect(browser.createElement).toHaveBeenCalledExactlyOnceWith('a')
    expect(MOBILE_FEEDBACK_ISSUES_URL).toBe('https://github.com/Lucy77m/GlassNews/issues')
    expect(browser.link).toMatchObject({
      href: MOBILE_FEEDBACK_ISSUES_URL, rel: 'noreferrer noopener', referrerPolicy: 'no-referrer', target: '_self',
    })
    expect(browser.fetch).not.toHaveBeenCalled()
    expect(browser.sendBeacon).not.toHaveBeenCalled()
  })

  it('reports a denied or missing clipboard and does not open a browser', async () => {
    const browser = browserFixture()
    browser.writeText.mockRejectedValueOnce(new Error('clipboard denied'))
    expect(await reportMobileFeedback()).toBe('copy_failed')
    vi.stubGlobal('navigator', {})
    expect(await reportMobileFeedback()).toBe('copy_failed')
    expect(browser.link.click).not.toHaveBeenCalled()
    expect(browser.fetch).not.toHaveBeenCalled()
  })

  it('retains the truthful copied-but-not-opened result if browser handoff fails', async () => {
    const browser = browserFixture()
    browser.link.click.mockImplementationOnce(() => { throw new Error('browser unavailable') })
    expect(await reportMobileFeedback()).toBe('open_failed')
    expect(browser.writeText).toHaveBeenCalledExactlyOnceWith(safeText)
    expect(browser.fetch).not.toHaveBeenCalled()
  })

  it('delegates Android copy and browser delivery to a fixed no-argument native action only', async () => {
    const browser = browserFixture()
    mock.isNativePlatform.mockReturnValue(true)
    mock.getPlatform.mockReturnValue('android')
    mock.isPluginAvailable.mockReturnValue(true)
    mock.reportFeedback
      .mockResolvedValueOnce({ status: 'opened' })
      .mockResolvedValueOnce({ status: 'copy_failed' })
      .mockResolvedValueOnce({ status: 'open_failed' })
      .mockResolvedValueOnce({ status: 'fixture-credential' })
      .mockRejectedValueOnce(new Error('fixture-detail'))
    for (const status of ['opened', 'copy_failed', 'open_failed', 'unavailable', 'unavailable']) {
      expect(await reportMobileFeedback()).toBe(status)
    }
    expect(mock.reportFeedback.mock.calls).toEqual([[], [], [], [], []])
    expect(mock.getMobileWebBuildVersion).not.toHaveBeenCalled()
    expect(browser.writeText).not.toHaveBeenCalled()
    expect(browser.link.click).not.toHaveBeenCalled()
    expect(browser.fetch).not.toHaveBeenCalled()
  })

  it('does not silently substitute a web route for an unavailable Android bridge', async () => {
    const browser = browserFixture()
    mock.isNativePlatform.mockReturnValue(true)
    mock.getPlatform.mockReturnValue('android')
    mock.isPluginAvailable.mockReturnValue(false)
    expect(await reportMobileFeedback()).toBe('unavailable')
    expect(mock.reportFeedback).not.toHaveBeenCalled()
    expect(browser.writeText).not.toHaveBeenCalled()
    expect(browser.createElement).not.toHaveBeenCalled()
  })

  it('provides identical nonblank message keys and placeholder sets in the four supported languages', () => {
    const keys = Object.keys(zh) as Array<keyof typeof zh>
    for (const locale of [en, ja, ko]) {
      expect(Object.keys(locale).sort()).toEqual([...keys].sort())
      for (const key of keys) {
        expect(locale[key].trim()).not.toBe('')
        expect(locale[key].match(/\{[^}]+\}/gu)).toEqual(zh[key].match(/\{[^}]+\}/gu))
      }
    }
  })
})
