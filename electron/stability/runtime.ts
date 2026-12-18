export const runtime = {
  safe:false, unclean:false, suspended:false, offline:false,
  lastSync:0, lastSyncMs:undefined as number|undefined, startupMs:undefined as number|undefined,
}
export function paused() {
  return runtime.safe || runtime.suspended || runtime.offline
}
