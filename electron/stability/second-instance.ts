interface SecondInstanceActions {
  isQuitting: () => boolean
  isReady: () => boolean
  markActivation: () => void
  handleDeepLink: (argv: readonly string[]) => { ok: boolean } | null
  focusMainWindow: () => void
}

export function handleSecondInstanceActivation(argv: readonly string[], actions: SecondInstanceActions): void {
  if (actions.isQuitting()) return
  actions.markActivation()
  // Parse even before readiness so the first renderer can consume any queued link.
  const link = actions.handleDeepLink(argv)
  // A valid deep link already focuses via the deep-link runtime.
  if (actions.isReady() && !link?.ok) actions.focusMainWindow()
}
