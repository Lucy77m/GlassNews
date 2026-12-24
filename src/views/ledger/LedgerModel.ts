import type { CapsuleStatus, PredictionCapsule } from '@/contracts/glassnews'
import { resolveReviewBucket } from '@/lib/review-queue'
import { tr } from '@/i18n/runtime'

export type LedgerQueueFilter = 'all' | 'due_today' | 'upcoming' | 'snoozed' | 'verified' | 'invalid_date'
export type VerifiedSubFilter =
  | 'all'
  | 'verified_true'
  | 'verified_partial'
  | 'verified_reversed'
  | 'verified_unclear'
export type VerifiedOutcome = Exclude<CapsuleStatus, 'pending'>
export type VerifyText = { status: VerifiedOutcome; note: string; urls: string; missed: string }
export type VerifyDraft = VerifyText & { errors: { note?: string; urls?: string } }

export const savedVerification = (capsule: PredictionCapsule): VerifyText => ({
  status: capsule.status === 'pending' ? 'verified_true' : capsule.status,
  note: capsule.verificationNote ?? '',
  urls: (capsule.evidenceUrls ?? []).join('\n'),
  missed: (capsule.missedVariables ?? []).join('、'),
})

export function verificationChanged(draft: VerifyText, capsule: PredictionCapsule) {
  const saved = savedVerification(capsule)
  return (Object.keys(saved) as Array<keyof VerifyText>).some((key) => draft[key] !== saved[key])
}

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

export function countLedgerBuckets(capsules: PredictionCapsule[], now: Date) {
  let overdue = 0
  let dueToday = 0
  let upcoming = 0
  let snoozed = 0
  let verified = 0
  let invalidDate = 0
  for (const item of capsules) {
    const b = resolveReviewBucket(item, now)
    if (b === 'overdue') overdue += 1
    else if (b === 'due_today') dueToday += 1
    else if (b === 'upcoming') upcoming += 1
    else if (b === 'snoozed') snoozed += 1
    else if (b === 'invalid_date') invalidDate += 1
    else verified += 1
  }
  return {
    all: capsules.length,
    overdue,
    dueToday,
    dueCombined: overdue + dueToday,
    upcoming,
    snoozed,
    verified,
    invalidDate,
  }
}

export function filterLedgerCapsules(
  capsules: PredictionCapsule[],
  queueFilter: LedgerQueueFilter,
  verifiedSubFilter: VerifiedSubFilter,
  now: Date,
) {
  return capsules.filter((item) => {
    const bucket = resolveReviewBucket(item, now)
    if (queueFilter === 'all') return true
    if (queueFilter === 'due_today') {
      return bucket === 'overdue' || bucket === 'due_today'
    }
    if (queueFilter === 'upcoming') return bucket === 'upcoming'
    if (queueFilter === 'snoozed') return bucket === 'snoozed'
    if (queueFilter === 'invalid_date') return bucket === 'invalid_date'
    const isVerified = bucket === 'verified' || bucket === 'unclear'
    if (!isVerified) return false
    return verifiedSubFilter === 'all' || item.status === verifiedSubFilter
  })
}

export function buildLedgerFilterOptions(counts: ReturnType<typeof countLedgerBuckets>) {
  const byFilter: Record<LedgerQueueFilter, number> = {
    all: counts.all,
    due_today: counts.dueCombined,
    upcoming: counts.upcoming,
    snoozed: counts.snoozed,
    verified: counts.verified,
    invalid_date: counts.invalidDate,
  }
  return QUEUE_FILTERS.map((item) => ({ value: item.id, label: `${item.label} (${byFilter[item.id]})` }))
}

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
