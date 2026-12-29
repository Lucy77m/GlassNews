import { useEffect, useState } from 'react'
import type { DeepLinkProtocolStatus } from '@/contracts/r23'
import { getR23Bridge } from '@/platform/r23-bridge'

/** glassnews:// 协议在这台电脑上的注册情况；读不到时为 null。 */
export function useProtocolStatus() {
  const [status, setStatus] = useState<DeepLinkProtocolStatus | null>(null)
  useEffect(() => {
    let active = true
    void getR23Bridge()?.deepLink?.getStatus()
      .then((next) => { if (active && next) setStatus(next) })
      .catch(() => {})
    return () => { active = false }
  }, [])
  return [status, setStatus] as const
}
