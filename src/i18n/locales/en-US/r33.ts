declare const __GN_MOBILE_WEB_PACKAGE_VERSION__: string | undefined

const desktopMessages = {
  'r33.low': 'Low load mode',
  'r33.lowHelp': 'Sync 3 sources at a time instead of 6, release closed pages after 15 seconds, turn off motion and pause automatic title translation and briefing image downloads. Manual actions remain available.',
  'r33.calm': 'Calm reading mode',
  'r33.calmHelp': 'Hide sidebar counts, topic totals, rankings and heat scores. Keep unread filters and reading progress.',
  'r33.calmOff': 'Turn off calm reading mode',
  'r33.calmOn': 'Turn on calm reading mode',
  'r33.selector': 'Set article selector for this site',
  'r33.clear': 'Clear site rule',
  'r33.invalid': 'Enter a simple CSS selector such as .article-body or #content p (up to 256 characters)',
  'r33.limit': 'Limit of 100 domains reached',
  'r33.missed': 'Site rule missed. Showing automatic extraction.',
  'r33.web': 'Show original page',
  'r33.retry': 'Retry extraction',
}

// Desktop keys are never requested by the frozen mobile UI.
export const r33 = typeof __GN_MOBILE_WEB_PACKAGE_VERSION__ === 'undefined'
  ? desktopMessages : {} as typeof desktopMessages
