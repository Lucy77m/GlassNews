import { computeDueAtFromPreset, type ReviewDuePresetId } from '@/lib/review-queue'

export function defaultCustomDueLocalValue(daysAhead = 3): string {
  const target = new Date(Date.now() + daysAhead * 24 * 3_600_000)
  const yyyy = target.getFullYear()
  const mm = String(target.getMonth() + 1).padStart(2, '0')
  const dd = String(target.getDate()).padStart(2, '0')
  const hh = String(target.getHours()).padStart(2, '0')
  const min = String(target.getMinutes()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`
}

export function resolveDueAt(preset: ReviewDuePresetId, customValue: string): string {
  return computeDueAtFromPreset(preset, new Date(), customValue)
}

export function isDuePresetValid(preset: ReviewDuePresetId, customValue: string): boolean {
  return preset !== 'custom' || Boolean(customValue && Number.isFinite(Date.parse(customValue)))
}
