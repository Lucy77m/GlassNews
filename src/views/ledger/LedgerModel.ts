import type { CapsuleStatus } from '@/contracts/glassnews'
import { tr } from '@/i18n/runtime'

export type LedgerQueueFilter = 'all' | 'due_today' | 'upcoming' | 'snoozed' | 'verified' | 'invalid_date'
export type VerifiedSubFilter =
  | 'all'
  | 'verified_true'
  | 'verified_partial'
  | 'verified_reversed'
  | 'verified_unclear'
export type VerifiedOutcome = Exclude<CapsuleStatus, 'pending'>

export const QUEUE_FILTERS: Array<{ id: LedgerQueueFilter; label: string }> = [
  { id: 'all', get label() { return tr('common.all') } },
  { id: 'due_today', get label() { return tr('aiDesk.expiresToday') } },
  { id: 'upcoming', get label() { return tr('aiDesk.toBeVerified') } },
  { id: 'snoozed', get label() { return tr('aiDesk.postponed') } },
  { id: 'verified', get label() { return tr('aiDesk.verified') } },
  { id: 'invalid_date', get label() { return tr('aiDesk.dateAnomaly') } },
]

export const VERIFIED_SUB_FILTERS: Array<{ id: VerifiedSubFilter; label: string }> = [
  { id: 'all', get label() { return tr('aiDesk.allVerified') } },
  { id: 'verified_true', get label() { return tr('aiDesk.asExpected') } },
  { id: 'verified_partial', get label() { return tr('aiDesk.partialDeviation') } },
  { id: 'verified_reversed', get label() { return tr('aiDesk.notEstablished') } },
  { id: 'verified_unclear', get label() { return tr('aiDesk.unableToJudge') } },
]

export const VERIFY_OUTCOMES: Array<{ value: VerifiedOutcome; glyph: string; label: string }> = [
  { value: 'verified_true', glyph: '✓', get label() { return tr('aiDesk.asExpected') } },
  { value: 'verified_partial', glyph: '~', get label() { return tr('aiDesk.partialDeviation') } },
  { value: 'verified_reversed', glyph: '✕', get label() { return tr('aiDesk.notEstablished') } },
  { value: 'verified_unclear', glyph: '?', get label() { return tr('aiDesk.unableToJudge') } },
]

export function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function formatMonthDayZh(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${d.getMonth() + 1}/${d.getDate()}`
}
