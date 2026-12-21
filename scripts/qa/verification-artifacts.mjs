/** Keep optional verification evidence separate without changing the default output paths. */
export function verificationArtifacts(runId = process.env.GLASSNEWS_VERIFY_RUN_ID) {
  if (runId === undefined || runId === '') return 'artifacts'
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/i.test(runId)) throw new Error('Invalid verification run identifier')
  return 'artifacts/verification-runs/run-' + runId
}
