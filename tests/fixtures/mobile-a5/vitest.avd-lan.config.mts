import base from '../../../vitest.config.ts'

if (process.env.GLASSNEWS_W5_AVD_LAN_GUARDED !== 'host-only' ||
    !process.env.NODE_OPTIONS?.includes('w5-loopback-guard.cjs')) {
  throw Error('Use the guarded mobile A5 AVD LAN fixture runner.')
}
export default {
  ...base,
  envDir: false,
  test: {
    ...base.test,
    projects: undefined,
    include: ['tests/fixtures/mobile-a5/w5-avd-lan-host.ts'],
    testTimeout: 220_000,
  },
}
