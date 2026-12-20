import type { Buffer } from 'node:buffer'

export interface PackedManifestMetadata {
  path: string
  name?: string
  version?: string
  license?: unknown
}

export interface PackedLicenseInputs {
  packed: readonly PackedManifestMetadata[]
  lockfile: string
  readPackaged(path: string): Buffer
  readInstalled(path: string): Buffer
}

export interface ResolvedPackedLicense {
  path: string
  owner: string
  version: string
  license: 'MIT'
  licensePath: string
}

export interface PackedLicenseReport {
  unknown: PackedManifestMetadata[]
  resolvedUnknown: ResolvedPackedLicense[]
  unresolvedUnknown: PackedManifestMetadata[]
}

export function classifyPackedLicenseMetadata(inputs: PackedLicenseInputs): PackedLicenseReport
