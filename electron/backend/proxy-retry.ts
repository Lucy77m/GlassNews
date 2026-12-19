// Retry configuration once, never a network request. Propagate the second failure.
export async function retryProxyOnce(configure: () => Promise<void>): Promise<void> {
  try {
    await configure()
  } catch {
    await configure()
  }
}
