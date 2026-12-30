const DATE_STYLES = {
  /** 16:20 / 4:20 PM */
  clock: { hour: 'numeric', minute: '2-digit' },
  /** 下午4时 / 4 PM */
  hour: { hour: 'numeric', hour12: true },
  /** 12月30日 */
  day: { month: 'short', day: 'numeric' },
  /** 12月30日周三 */
  weekday: { month: 'short', day: 'numeric', weekday: 'short' },
} satisfies Record<string, Intl.DateTimeFormatOptions>

const formatters = new Map<string, Intl.DateTimeFormat>()

/** Formatters are costly to build, so each locale and style keeps one. */
export function formatDateAs(style: keyof typeof DATE_STYLES, locale: string, value: string | number | Date): string {
  const key = locale + ':' + style
  let formatter = formatters.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(locale, DATE_STYLES[style])
    formatters.set(key, formatter)
  }
  return formatter.format(new Date(value))
}
