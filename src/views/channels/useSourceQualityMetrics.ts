import { useEffect, useState } from 'react'
import type { SourceQualityMetric } from '@/contracts/provenance'
import { getProvenanceBridge } from '@/platform/provenance-bridge'

const NONE: SourceQualityMetric[] = []

/** 报摊只用来标出异常源，读不到时当作没有问题，不影响列表。 */
export function useSourceQualityMetrics(): SourceQualityMetric[] {
  const [metrics, setMetrics] = useState(NONE)
  useEffect(() => {
    let current = true
    void getProvenanceBridge()?.getSourceQuality?.(30)
      .then((report) => { if (current) setMetrics(report.sources) }).catch(() => {})
    return () => { current = false }
  }, [])
  return metrics
}
