import { onTestFinished } from 'vitest'
import { getRuntimeLocale, setRuntimeLocale } from '@/i18n/runtime'
import { resolveUiLocale } from '@/i18n/types'

/** Set only the locale exposed by the test host; leave OS platform and real resolution intact. */
export function fixtureSystemUiLocale(language: string, options?: { initializeRuntime?: boolean }): void {
  const navigator = globalThis.navigator
  const original = Object.getOwnPropertyDescriptor(navigator, 'language')
  const priorRuntime = getRuntimeLocale()
  Object.defineProperty(navigator, 'language', { configurable: true, get: () => language })
  onTestFinished(() => {
    if (original) Object.defineProperty(navigator, 'language', original)
    else Reflect.deleteProperty(navigator, 'language')
    setRuntimeLocale(priorRuntime)
  })
  // Direct adapter tests have no renderer to initialize tr() before they invoke it.
  if (options?.initializeRuntime) setRuntimeLocale(resolveUiLocale('system', language))
}
