/** Only codes produced by the supported transports may enter an activity row or UI error. */
const PUBLIC_CODES = new Set([
  'WEBDAV_REQUEST_FAILED', 'WEBDAV_REMOTE_DOCUMENT_INVALID', 'WEBDAV_PASSPHRASE_REQUIRED',
  'WEBDAV_MANIFEST_REVISION_REQUIRED', 'WEBDAV_MANIFEST_CREATE_UNVERIFIED',
  'WEBDAV_UNSAFE_ADDRESS', 'WEBDAV_TARGET_REQUIRES_PASSWORD',
  'LOCAL_NETWORK_PERMISSION_DENIED','LOCAL_NETWORK_MANUAL_ACTION_REQUIRED','LOCAL_NETWORK_UNAVAILABLE',
  'NOT_FOUND','UNSUPPORTED_MEDIA_TYPE','PAYLOAD_TOO_LARGE','INVALID_JSON','UNAUTHORIZED','INVALID_REQUEST',
  'UNSUPPORTED_PROTOCOL','STALE_REQUEST','INVALID_ENVELOPE','INTERNAL_ERROR',
  'NO_WEBCRYPTO','INVALID_HEX','INVALID_HOST','INVALID_PORT','INVALID_FINGERPRINT','INVALID_CODE',
  'INVALID_URI','INVALID_SCHEME','LOOPBACK_FORBIDDEN','PUBLIC_HOST_FORBIDDEN','INVALID_PACKAGE',
  'MISSING_PASSPHRASE','DECRYPT_FAILED','INVALID_PAYLOAD','FLAG_MISMATCH','INVALID_BODY','UNSUPPORTED_VERSION',
  'LAN_TIMEOUT','LAN_IO_ERROR','CERTIFICATE_PIN_OR_TLS_FAILED','REQUEST_TOO_LARGE','HTTP_REDIRECT_REJECTED',
  'INVALID_PAIRING','INVALID_RESPONSE','REMOTE_ERROR','LAN_SYNC_FAILED','GNXFER_EXPORT_FAILED','GNXFER_IMPORT_FAILED',
  'HTTP_TIMEOUT','HTTP_CANCELLED','HTTP_UNAVAILABLE','HTTP_TOO_LARGE','HTTP_DESTINATION_REJECTED',
  'NETWORK_REQUEST_CANCELLED','NETWORK_RESPONSE_TOO_LARGE','NETWORK_REQUEST_REJECTED','NETWORK_PROXY_UNVERIFIABLE',
  'NETWORK_DESTINATION_REJECTED','NETWORK_REQUEST_TIMEOUT','NETWORK_REQUEST_BUSY','NETWORK_REQUEST_FAILED',
])
export function statusDiagnostic(status: unknown, fallback: string): string {
  return typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599
    ? `HTTP_${status}` : fallback
}
export function syncDiagnostic(value: unknown, fallback: string): string {
  const candidate = typeof value === 'string' ? value
    : value && typeof value === 'object' && 'code' in value && typeof value.code === 'string' ? value.code
    : value instanceof Error ? value.message : null
  if (typeof candidate !== 'string') return fallback
  if (PUBLIC_CODES.has(candidate) || /^HTTP_[1-5]\d\d$/.test(candidate)) return candidate
  // The pure WebDAV client raises a fixed-format status. Never return an adapter's text.
  const match = /^WebDAV (?:GET|PUT|PROPFIND|MKCOL) 失败（HTTP ([1-5]\d\d)）$/.exec(candidate)
  return match ? statusDiagnostic(Number(match[1]), fallback) : fallback
}
