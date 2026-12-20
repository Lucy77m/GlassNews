import base from '../../../vitest.config.ts'

if (process.env.GLASSNEWS_W5_AVD_FILES_GUARDED !== 'offline' ||
    !process.env.NODE_OPTIONS?.includes('w5-loopback-guard.cjs')) {
  throw Error('Use the isolated A5 W5 AVD file fixture runner.')
}
export default {
  ...base,
  envDir: false,
  test: { ...base.test, projects: undefined, include: ['tests/fixtures/mobile-a5/w5-avd-file-assets.ts'] },
}
