import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  supported: true,
  failOnShow: false,
  instances: [] as {
    options: { title: string; body: string }
    show: ReturnType<typeof vi.fn>
    close: ReturnType<typeof vi.fn>
    emit: (event: string) => boolean
  }[],
}))

vi.mock('electron', async () => {
  const { EventEmitter } = await import('node:events')
  return {
    app: {},
    Notification: class extends EventEmitter {
      static isSupported() { return native.supported }
      constructor(readonly options: { title: string; body: string }) {
        super()
        native.instances.push(this)
      }
      show = vi.fn(() => { if (native.failOnShow) this.emit('failed') })
      close = vi.fn(() => this.emit('close'))
    },
  }
})

import {
  configureDesktopNotice, disposeDesktopNotices, resetDesktopNoticeStateForTests, showDesktopNotice,
  type DesktopNoticeRequest,
} from '../electron/desktop-notice'
import { showRuleNotification } from '../electron/backend/rule-notifications'
import { mainT } from '../electron/i18n-main'
import { UI_LOCALES } from '../src/i18n/types'

let settings: { appearance: { language: string }; reminders: { quietHoursEnabled: boolean; mutedUntil: string } }
const focus = vi.fn()
const show = (title: string, options: Omit<Partial<DesktopNoticeRequest>, 'title'> = {}) =>
  showDesktopNotice({ title, body: 'body', category: 'alert-batch', ...options })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 11, 18, 12))
  focus.mockReset()
  native.supported = true
  native.failOnShow = false
  native.instances.length = 0
  settings = { appearance: { language: 'zh-CN' }, reminders: { quietHoursEnabled: false, mutedUntil: '' } }
  configureDesktopNotice({ onFocusMainWindow: focus, getSettings: () => settings, localeT: mainT })
})

afterEach(() => {
  resetDesktopNoticeStateForTests()
  vi.useRealTimers()
})

describe('R25 native desktop notice service', () => {
  it('has one native creation point in desktop source', () => {
    const excluded = new Set(['electron/desktop-notice.ts', 'src/mobile', 'src/components/liquid-glass'])
    const offenders: string[] = []
    function walk(dir: string): void {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = dir + '/' + entry.name
        if (excluded.has(path)) continue
        if (entry.isDirectory()) walk(path)
        else if (entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name) &&
          /\bnew\s+Notification\s*\(/.test(readFileSync(join(process.cwd(), path), 'utf8'))) offenders.push(path)
      }
    }
    walk('electron')
    walk('src')
    expect(offenders).toEqual([])
    expect(readFileSync('electron/desktop-notice.ts', 'utf8').match(/\bnew\s+Notification\s*\(/g)).toHaveLength(1)
  })

  it('closes only at 3000 ms and ignores a late click', () => {
    expect(show('fresh')).toEqual({ shown: true })
    const [notice] = native.instances
    vi.advanceTimersByTime(2999)
    expect(notice.close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(notice.close).toHaveBeenCalledOnce()
    expect(vi.getTimerCount()).toBe(0)
    notice.emit('click')
    expect(focus).not.toHaveBeenCalled()
  })

  it('cancels the timer before focusing, then navigates once', () => {
    const events: string[] = []
    focus.mockImplementation(() => {
      expect(vi.getTimerCount()).toBe(0)
      events.push('focus')
    })
    const onClick = vi.fn(() => events.push('review'))
    show('due', { category: 'due-review', onClick })
    const [notice] = native.instances
    notice.emit('click')
    notice.emit('click')
    vi.advanceTimersByTime(5000)
    expect(events).toEqual(['focus', 'review'])
    expect(onClick).toHaveBeenCalledOnce()
    expect(notice.close).toHaveBeenCalledOnce()
  })

  it('lets rule clicks refocus the app through the same entry point', () => {
    const reminders = {
      desktopNotifications: true, mutedUntil: '', quietHoursEnabled: false,
      boostKeywordAlerts: true, watchedTopicAlerts: true, githubReleaseAlerts: true, dailyBriefingAlerts: true,
      quietHoursStart: '22:00', quietHoursEnd: '08:00',
    }
    const rules = [{ ruleId: 'rule-1', topicId: 'topic-1', title: 'Match', body: 'New headline' }]
    expect(showRuleNotification(rules, reminders)).toBe(1)
    expect(native.instances[0].options).toEqual({ title: 'Match', body: 'New headline' })
    native.instances[0].emit('click')
    expect(focus).toHaveBeenCalledOnce()
  })

  it('releases slots and timers on both native close and failure', () => {
    for (const title of ['one', 'two', 'three']) show(title)
    native.instances[0].emit('close')
    native.instances[1].emit('failed')
    expect(vi.getTimerCount()).toBe(1)
    expect(show('four')).toEqual({ shown: true })
    expect(show('five')).toEqual({ shown: true })
    expect(vi.getTimerCount()).toBe(3)
    vi.advanceTimersByTime(3000)
    expect(native.instances.slice(0, 2).every(notice => notice.close.mock.calls.length === 0)).toBe(true)
    expect(native.instances.slice(2).every(notice => notice.close.mock.calls.length === 1)).toBe(true)
  })

  it('does not retain a failed synchronous show or block a retry', () => {
    native.failOnShow = true
    expect(show('retry')).toEqual({ shown: false, reason: 'failed' })
    expect(vi.getTimerCount()).toBe(0)
    native.failOnShow = false
    expect(show('retry')).toEqual({ shown: true })
  })

  it('dedupes normalized titles for 60 seconds across categories', () => {
    expect(show(' A headline ')).toEqual({ shown: true })
    vi.advanceTimersByTime(59_999)
    expect(show('a HEADLINE', { category: 'tray-hint' })).toEqual({ shown: false, reason: 'deduped' })
    vi.advanceTimersByTime(1001)
    expect(show('a headline')).toEqual({ shown: true })
  })

  it('caps native activity at 3 and combines three overflow entries into one translated summary', () => {
    for (const title of ['one', 'two', 'three']) expect(show(title)).toEqual({ shown: true })
    const onClick = vi.fn()
    expect(show('four', { category: 'due-review', onClick })).toEqual({ shown: false, reason: 'queued' })
    expect(show(' FOUR ')).toEqual({ shown: false, reason: 'deduped' })
    expect(show('five')).toEqual({ shown: false, reason: 'queued' })
    expect(show('six', { dedupe: false })).toEqual({ shown: false, reason: 'queued' })
    vi.advanceTimersByTime(2999)
    expect(native.instances).toHaveLength(3)
    expect(native.instances.every(notice => notice.close.mock.calls.length === 0)).toBe(true)
    vi.advanceTimersByTime(251)
    expect(native.instances).toHaveLength(4)
    expect(native.instances.slice(0, 3).every(notice => notice.close.mock.calls.length === 1)).toBe(true)
    expect(native.instances[3].options).toEqual({ title: 'GlassNews 提醒', body: '另有 3 条提醒' })
    native.instances[3].emit('click')
    expect(focus).toHaveBeenCalledOnce()
    expect(onClick).toHaveBeenCalledOnce()
  })

  it.each(['tray-hint', 'due-review'] as const)('suppresses %s during quiet hours and mute', category => {
    settings.reminders.quietHoursEnabled = true
    vi.setSystemTime(new Date(2026, 11, 18, 23))
    expect(show('quiet', { category })).toEqual({ shown: false, reason: 'suppressed' })
    settings.reminders.quietHoursEnabled = false
    settings.reminders.mutedUntil = new Date(2026, 11, 20).toISOString()
    expect(show('paused', { category })).toEqual({ shown: false, reason: 'suppressed' })
    expect(native.instances).toHaveLength(0)
  })

  it('rechecks current mute before dispatching an overflow summary', () => {
    for (const title of ['one', 'two', 'three', 'four']) show(title)
    settings.reminders.mutedUntil = new Date(2026, 11, 20).toISOString()
    vi.advanceTimersByTime(4000)
    expect(native.instances).toHaveLength(3)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('disposes all pending native work on quit', () => {
    for (const title of ['one', 'two', 'three', 'four']) show(title)
    expect(vi.getTimerCount()).toBe(4)
    disposeDesktopNotices()
    expect(vi.getTimerCount()).toBe(0)
    expect(native.instances.every(notice => notice.close.mock.calls.length === 1)).toBe(true)
    expect(show('late')).toEqual({ shown: false, reason: 'suppressed' })
    vi.advanceTimersByTime(5000)
    expect(native.instances).toHaveLength(3)
  })

  it('avoids launching the native shell while in an isolated test profile', () => {
    configureDesktopNotice({ onFocusMainWindow: focus, getSettings: () => settings, localeT: mainT, enabled: false })
    expect(show('blocked')).toEqual({ shown: false, reason: 'suppressed' })
    expect(native.instances).toHaveLength(0)
    configureDesktopNotice({ onFocusMainWindow: focus, getSettings: () => settings, localeT: mainT })
    native.supported = false
    expect(show('unavailable')).toEqual({ shown: false, reason: 'unsupported' })
  })

  it.each(UI_LOCALES)('has parameterized overflow copy for %s', language => {
    const current = { appearance: { language } }
    expect(mainT('r25.noticeOverflowTitle', current)).not.toBe('r25.noticeOverflowTitle')
    expect(mainT('r25.noticeOverflowBody', current)).toContain('{count}')
  })
})
