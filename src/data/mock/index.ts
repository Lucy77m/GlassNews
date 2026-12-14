import { capsules } from './capsules'
import { clusters } from './clusters'
import { debates } from './debates'
import { swarms } from './swarms'

export { clusters, debates, swarms, capsules }

export const getCluster = (id: string) =>
  clusters.find((cluster) => cluster.id === id) ?? clusters[0]

export const getDebate = (clusterId: string) =>
  debates.find((debate) => debate.clusterId === clusterId)

export const getSwarm = (clusterId: string) =>
  swarms.find((swarm) => swarm.clusterId === clusterId)
