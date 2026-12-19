/** Stage A4 — Desktop renderer contract for LAN transfer & `.gnxfer` migration IPC. */

export interface LanTransferSessionInfo {
  host: string
  port: number
  certFp: string
  code: string
  pairingUri: string
  qrSvg: string
  startedAt: string
  expiresAt: string
}

export interface LanTransferStartResult {
  ok: boolean
  session?: LanTransferSessionInfo
  error?: string
}

export interface LanTransferGnxferExportInput {
  passphrase: string
  includeCredentials?: boolean
}

export interface LanTransferGnxferExportResult {
  ok: boolean
  packageText?: string
  byteSize: number
  includeCredentials?: boolean
  error?: string
}

export interface LanTransferGnxferImportInput {
  packageText: string
  passphrase: string
}

export interface LanTransferGnxferImportResult {
  ok: boolean
  includeCredentials?: boolean
  backupImported?: boolean
  importedSettings?: boolean
  importedRecordCount?: number
  credentialsApplied?: { webdav: boolean; feedSync: number; byok: number }
  error?: string
}

export interface LanTransferBridge {
  startSession: () => Promise<LanTransferStartResult>
  stopSession: () => Promise<{ ok: boolean }>
  status: () => Promise<{ active: boolean; session?: LanTransferSessionInfo; syncCount?: number }>
  exportGnxfer: (input: LanTransferGnxferExportInput) => Promise<LanTransferGnxferExportResult>
  importGnxfer: (input: LanTransferGnxferImportInput) => Promise<LanTransferGnxferImportResult>
}
