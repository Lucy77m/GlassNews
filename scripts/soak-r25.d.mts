export interface SoakOptions {
  durationMs: number
  intervalMs: number
  warmupMs: number
  packaged: boolean
}

export interface SoakSample {
  mainRssBytes: number
  rendererRssBytes: number
  stabilityEvents: number
  healthSnapshots: number
}

export interface ClosedSoakDatabase {
  schemaVersion: number
  integrity: string[]
  stabilityEvents: number
  healthSnapshots: number
}

export interface SoakVerdict {
  checks: {
    gracefulExit: boolean
    sentinelCleared: boolean
    rssWithin25Percent: boolean
    stabilityWithin500: boolean
    snapshotsWithin400: boolean
    sqlite23: boolean
    databaseIntegrity: boolean
  }
  steadyGrowth: number
  baselineRssBytes: number
  endRssBytes: number
  medianWindow: number
  maxStabilityEvents: number
  maxHealthSnapshots: number
  passed: boolean
}

export function parseSoakArgs(args: string[]): SoakOptions
export function soakVerdict(
  samples: SoakSample[], final: ClosedSoakDatabase, exitCode: number, sentinelExists: boolean,
): SoakVerdict
export function runSoak(options: SoakOptions): Promise<Partial<SoakVerdict> & {
  status: 'PASS' | 'FAIL'
  samples: SoakSample[]
  error?: string
}>
