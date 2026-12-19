export default {
  testDir:'./e2e',
  testMatch:'**/*.spec.ts',
  // Only exclude specs owned by playwright.mobile.config.ts (own server and browser).
  testIgnore: ['mobile-a1.spec.ts', 'mobile-a2.spec.ts', 'mobile-a3.spec.ts', 'mobile-a4.spec.ts', 'mobile-a5-ui.spec.ts'],
  timeout:120_000,
  outputDir:'artifacts/playwright',
  workers:1,
}
