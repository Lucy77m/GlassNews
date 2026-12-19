/**
 * Desktop compatibility thin shell — pure structured LLM protocol lives in
 * `src/core/byok-provider-pure.ts`. This shell injects the desktop net-client
 * routed fetch so proxy / dual-network behaviour is preserved.
 */
import type { BackendDebateInput } from '../../src/contracts/backend'
import type { TopicCluster } from '../../src/contracts/glassnews'
import { buildEvidenceGuardrails, type PromptGuardrailOptions } from './prompt-guardrails'
import { getBackendFetch } from './net-client'
import {
  buildDebatePrompt as buildDebatePromptPure,
  buildStructuredProviderPayload,
  callStructuredProvider as callStructuredProviderPure,
  type DebateProviderPayload,
  type StructuredCallOptions,
  type StructuredCallResult,
} from '../../src/core/byok-provider-pure'

export {
  DEBATE_OBSERVER_ROLES,
  normalizeOllamaBaseUrl,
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

export function buildDebatePrompt(cluster: TopicCluster, maxRounds: number, guardrails?: PromptGuardrailOptions): string {
  return buildDebatePromptPure(cluster, maxRounds, buildEvidenceGuardrails(guardrails ?? {}))
}

export function buildDebateProviderPayload(
  input: BackendDebateInput,
  cluster: TopicCluster,
  secret?: string,
  guardrails?: PromptGuardrailOptions,
): DebateProviderPayload {
  return buildStructuredProviderPayload(input, buildDebatePrompt(cluster, input.maxRounds, guardrails), secret)
}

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
