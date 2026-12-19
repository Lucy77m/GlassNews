import type { FullConfig } from '@playwright/test'

export default async function verifyMobileServer(config: FullConfig) {
  const res = await fetch(String(config.metadata.mobileE2eOrigin) + '/__glassnews_e2e_run')
  const body = await res.json() as { run?: string; stamp?: string }
  if (!res.ok || body.run !== process.env.GN_MOBILE_E2E_RUN || body.stamp !== config.metadata.mobileE2eStamp) {
    throw new Error('Mobile E2E service does not match this run and checkout')
  }
}
