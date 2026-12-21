import type { FetchLike } from './net-client'
import { createRouteAwareFetch } from './net-client'
import { limitDomain } from '../stability/domain-limit'
import { isProxyConfigured, resolveProxyMode, resolveSourceRoutePlan, type RouteSourceInput } from './source-routing'
import type { RouteTracker, SourceRoutingConfig } from '../../src/contracts/source-routing'

/** Use the same persisted source route for syncing and inspecting that source. */
export function createSourceSyncFetch(
  source: Omit<RouteSourceInput, 'proxyMode'>,
  sourceRouting: SourceRoutingConfig = {},
  options: { keys?: string[]; tracker?: RouteTracker; isAborted?: () => boolean } = {},
): FetchLike {
  const proxyMode = resolveProxyMode(sourceRouting.sourceProxyModes, options.keys ?? [])
  let routed: FetchLike | undefined
  return (input, init) => {
    const inputUrl = input instanceof Request ? input.url : String(input)
    routed ??= limitDomain(createRouteAwareFetch(resolveSourceRoutePlan({
      ...source,
      url: source.url ?? inputUrl,
      proxyMode,
    }, isProxyConfigured(sourceRouting.customProxyUrl)), options))
    return routed(input, init)
  }
}
