import { createBrowserPlatformAdapter, setPlatformAdapter } from '@/platform'

// Initialize the isolated mobile platform adapter before any store module evaluates.
setPlatformAdapter(
  createBrowserPlatformAdapter({
    runtime: 'mobile-web',
    storagePrefix: 'glassnews.mobile',
  }),
)
