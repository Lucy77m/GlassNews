import type { Plugin } from 'vite'
export function readMobileWebPackageVersion(root: string): string
export function fingerprintMobileRenderer(dir: string): { schema: 1; rendererSha256: string; fileCount: number }
export function mobileBuildInformation(): Plugin
