import type { ReclusterRecentOptions, ReclusterRecentResult, SourceHealthProbeResult } from '../contracts/r9'
import type { SourceConnectivityRequest, SourceConnectivityResult } from '../contracts/source-routing'
import { tr } from '@/i18n/runtime'

export function unavailableConnectivity(request?: SourceConnectivityRequest): SourceConnectivityResult {
  return {
    probedAt: new Date().toISOString(),
    target: request?.target ?? 'all',
    items: [],
    summary: { total: 0, ok: 0, empty: 0, failed: 0, switched: 0, blockedDomains: 0 },
  }
}

export function unavailableSourceProbe(): SourceHealthProbeResult {
  return {
    probedAt: new Date().toISOString(),
    items: [],
    summary: { total: 0, healthy: 0, slow: 0, failing: 0, notModified: 0, avgLatencyMs: 0 },
    error: tr('common.sourcePhysicalExaminationCannotBe'),
  }
}

export function unavailableRecluster(options?: ReclusterRecentOptions): ReclusterRecentResult {
  return {
    ok: false, windowHours: options?.windowHours ?? 72, scannedSources: 0, topicsBefore: 0,
    topicsAfter: 0, mergedTopics: 0, protectedTopics: 0, durationMs: 0,
    error: tr('common.theCurrentEnvironmentCannotRecalculate'),
  }
}
