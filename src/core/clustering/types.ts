import type { TopicCategory } from '../../contracts/glassnews'

export type SourceCategory = Exclude<TopicCategory, 'all'>

export type ScriptLanguage = 'zh' | 'en' | 'ja' | 'ko' | 'mixed' | 'unknown'

export interface ClusterMatchSource {
  title: string
  excerpt: string
  publishedAt: string
  url?: string
  publisher?: string
}

export interface ClusterMatchCandidate {
  id?: string
  headline: string
  neutralSummary: string
  updatedAt?: string
  sourceUrls?: string[]
  representatives?: ClusterMatchSource[]
}

export type BilingualConcept = {
  id: string
  enAliases: string[]
  zhAliases: string[]
  jaAliases?: string[]
  koAliases?: string[]
}

export interface BilingualEntity {
  qid: string | null
  type: string
  en: string[]
  zh: string[]
}

export interface BilingualVerbFamily {
  id: string
  en: string[]
  zh: string[]
}

export interface XlingualLexicon {
  entities: BilingualEntity[]
  verbs: BilingualVerbFamily[]
}

export interface XlingualInput {
  title: string
  excerpt?: string
}
