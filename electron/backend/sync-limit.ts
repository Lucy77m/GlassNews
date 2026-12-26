export function syncLimit(settings: unknown) {
  const desktop = (settings as { desktop?: { lowLoadMode?: unknown } } | null)?.desktop
  return desktop?.lowLoadMode === true ? 3 : 6
}
