import base from '../../../vitest.config.ts'

if (process.env.GLASSNEWS_W5_WEBDAV_GUARDED !== 'loopback-only' ||
    !process.env.NODE_OPTIONS?.includes('w5-loopback-guard.cjs')) {
  throw Error('Use scripts/verify-mobile-a5-w5-webdav.ps1 to run the guarded W5 host fixture.')
}

// Explicit host-only fixture: intentionally not discovered by ordinary Vitest.
export default {
  ...base,
  envDir: false, // Never let Vite read .env files from a checkout or its parents.
  test: {
    ...base.test,
    projects: undefined,
    include: ['tests/fixtures/mobile-a5/w5-webdav-loopback.ts'],
  },
}
