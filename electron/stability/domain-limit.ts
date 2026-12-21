import type { FetchLike } from '../backend/net-client'
import { createPeriodicExpirySweep } from './expiring-map'

export function retryDelay(header: string | null, failures: number, now: number) {
  const server = header && /^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header ?? '')-now
  return Math.max(Number.isFinite(server) ? server : 0, Math.min(900000,1000*2**Math.min(failures,10))*(1+Math.random()*0.25))
}

// FIFO per host. Return a local 429 while cooling down so route failover never fires.
export function createDomainLimiter() {
  const queues = new Map<string,Promise<void>>()
  const cooldown = new Map<string,{until:number;failures:number}>()
  const sweep = createPeriodicExpirySweep(cooldown, (value) => value.until + 900_000)
  return (fetcher: FetchLike): FetchLike => async (input,init) => {
    const host = new URL(typeof input==='string'||input instanceof URL ? input : input.url).hostname
    const prior = queues.get(host)
    let release!: ()=>void
    const current = new Promise<void>(resolve=>{release=resolve})
    queues.set(host,current)
    try {
      if (prior) await prior
      init?.signal?.throwIfAborted()
      const now = Date.now()
      sweep(now)
      const state = cooldown.get(host)
      if (state && state.until > now) return new Response(null,{status:429})
      const response = await fetcher(input,init)
      if (response.status===429) {
        const failures = (state && state.until + 900_000 > now ? state.failures : 0) + 1
        const settledAt = Date.now()
        cooldown.set(host, { failures, until: settledAt + retryDelay(response.headers.get('retry-after'), failures, settledAt) })
      } else if (response.ok) cooldown.delete(host)
      return response
    } finally {
      release()
      if (queues.get(host)===current) queues.delete(host)
    }
  }
}

export const limitDomain = createDomainLimiter()
