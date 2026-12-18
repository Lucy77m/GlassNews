import { translate, type I18nKey, type TranslateVars } from './index'
import { formatRelativeTimeWith } from './relative-time-pure'
import type { UiLocale } from './types'

/**
 * 运行时语言槽：供组件作用域之外的辅助函数与模块级常量 getter 读取当前界面语言。
 * React 组件仍应优先通过 `useI18n()` 的 `t()` 取词，`useI18n` 会在每次渲染时同步此值。
 */
let runtimeLocale: UiLocale = 'zh-CN'

export function setRuntimeLocale(locale: UiLocale): void {
  runtimeLocale = locale
}

export function getRuntimeLocale(): UiLocale {
  return runtimeLocale
}

/** 非组件上下文（事件回调、工具函数、模块级 getter）的翻译入口。 */
export function tr(key: I18nKey, vars?: TranslateVars): string {
  return translate(runtimeLocale, key, vars)
}

/** 按指定界面语言格式化相对时间（默认使用运行时语言）。 */
export function formatRelativeTime(
  isoDate: string,
  locale: UiLocale = runtimeLocale,
  nowMs: number = Date.now(),
): string {
  return formatRelativeTimeWith(translate, isoDate, locale, nowMs)
}
