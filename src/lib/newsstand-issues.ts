import type { I18nKey } from '@/i18n'
import type { SourceQualityMetric } from '@/contracts/provenance'
import type { ChannelEntry } from './channel-directory'

const MIN_REPRINT_SAMPLE = 5

/** 只给异常源列问题，正常源返回空。最多两条，先说影响能不能读到的。 */
export function newsstandIssues(entry: ChannelEntry, metrics: readonly SourceQualityMetric[]): I18nKey[] {
  const metric = metrics.find((item) => item.platform === entry.id && (entry.id !== 'rss' || item.sourceLabel === entry.label))
  const issues: I18nKey[] = []
  if ((entry.status?.consecutiveFailures ?? metric?.consecutiveFailures ?? 0) >= 3) issues.push('r41.issue.failures')
  if (metric?.stale) issues.push('r41.issue.stale')
  if (metric?.paywallHint === 'hard') issues.push('r41.issue.paywall')
  if (metric && metric.totalItems >= MIN_REPRINT_SAMPLE && metric.reprintRatio >= 0.6) issues.push('r41.issue.reprints')
  return issues.slice(0, 2)
}
