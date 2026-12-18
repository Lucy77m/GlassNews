/**
 * Desktop compatibility thin shell — pure structured LLM protocol lives in
 * `src/core/byok-provider-pure.ts`. This shell injects the desktop net-client
 * routed fetch so proxy / dual-network behaviour is preserved.
 */
import type { BackendDebateInput } from '../../src/contracts/backend'
import { getBackendFetch } from './net-client'
import {
  callStructuredProvider as callStructuredProviderPure,
  type StructuredCallOptions,
  type StructuredCallResult,
} from '../../src/core/byok-provider-pure'

export {
  DEBATE_OBSERVER_ROLES,
  buildDebatePrompt,
  normalizeOllamaBaseUrl,
  buildDebateProviderPayload,
  buildStructuredProviderPayload,
  redactSecretText,
  readProviderErrorDetail,
  extractProviderText,
  extractProviderUsage,
  estimateTokensFromText,
  classifyProviderError,
  buildGroundedPrompt,
  validateGroundedCitations,
  GROUNDING_NOTICE,
  COMMENT_SYNTHESIS_DISCLAIMER,
  type DebateProviderPayload,
  type ProviderUsage,
  type StructuredCallOptions,
  type StructuredCallResult,
} from '../../src/core/byok-provider-pure'

export async function callStructuredProvider(
  input: Pick<BackendDebateInput, 'kind' | 'baseUrl' | 'model'>,
  prompt: string,
  secret: string | undefined,
  options: StructuredCallOptions = {},
): Promise<StructuredCallResult> {
  return callStructuredProviderPure(input, prompt, secret, {
    ...options,
    fetchImpl: options.fetchImpl ?? ((url, init) => getBackendFetch(String(url))(url, init)),
  })
}
