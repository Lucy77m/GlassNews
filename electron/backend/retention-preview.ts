import { pruneExpiredData } from './storage-maintenance'

export function retentionDays(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 3650) throw new RangeError('Invalid retention')
  return value
}

export function previewRetention(days: number, options?: Parameters<typeof pruneExpiredData>[1]) {
  const result = pruneExpiredData(retentionDays(days),{...options,compact:false,preview:true})
  const rows = Object.fromEntries(Object.entries(result).filter(([key])=>key.startsWith('deleted'))) as Record<string,number>
  return {rows,bytes:result.freedBytes}
}
