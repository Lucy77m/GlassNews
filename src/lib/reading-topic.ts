import { useSyncExternalStore } from 'react'
import type { TopicCluster } from '@/contracts/glassnews'

/** The hotspot the reader opened. The workspace keeps it while a refresh or filter leaves it out of the list. */
let current: TopicCluster | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const getReadingTopic = () => current

export const useReadingTopic = () => useSyncExternalStore(subscribe, getReadingTopic, getReadingTopic)

export function setReadingTopic(topic: TopicCluster | null): void {
  if (topic === current) return
  current = topic
  listeners.forEach((listener) => listener())
}
