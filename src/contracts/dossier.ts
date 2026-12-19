import type { TimeBasis } from './glassnews'
import type {
  ProvenanceKind,
  RumorDomain,
  RumorEvidenceQuote,
  RumorSignal,
  RumorState,
  VerifiableQuoteItem,
} from './provenance'

export type DossierPlatform = 'wechat' | 'bilibili' | 'xiaohongshu' | 'research'
export type DossierStatus = 'inbox' | 'researching' | 'drafting' | 'published'
export type DossierItemKind = 'topic' | 'saved' | 'highlight' | 'note'
export type DossierDraftMode = 'ai_outline' | 'ai_fact_check'
export type DossierDraftStatus = 'running' | 'completed' | 'failed' | 'aborted'

export type CitationFormat = 'csl-json' | 'bibtex' | 'ris' | 'gbt7714' | 'apa7'
export type CreatorBriefFormat = 'markdown' | 'wechat-html' | CitationFormat

export interface TopicDossier {
  id: string
  title: string
  angleNote: string
  targetPlatform: DossierPlatform
  status: DossierStatus
  tags: string[]
  draftMarkdown: string
  createdAt: string
  updatedAt: string
}

export interface DossierItem {
  id: string
  dossierId: string
  itemKind: DossierItemKind
  entityId: string
  title: string
  url?: string
  excerpt: string
  userNote: string
  sortOrder: number
  addedAt: string
}

export interface DossierDraftRecord {
  id: string
  dossierId: string
  mode: DossierDraftMode
  targetPlatform: DossierPlatform
  providerId: string
  providerKind: string
  model: string
  status: DossierDraftStatus
  tokenBudget: number
  tokensUsed: number
  usageEstimated: boolean
  payloadJson?: string
  errorCode?: string
  errorMessage?: string
  startedAt: string
  completedAt?: string
  durationMs?: number
}

export interface DossierSummary extends TopicDossier {
  itemCount: number
  topicCount: number
  savedCount: number
  highlightCount: number
  noteCount: number
  draftCount: number
}

export interface DossierPacketSource {
  refIndex: number
  sourceId: string
  platform: string
  sourceLabel: string
  region: string
  title: string
  url: string
  excerpt: string
  authorHandle?: string
  observedAt: string
  publishedAt?: string
  timeBasis: TimeBasis
  provenanceKind: ProvenanceKind
  isReprint: boolean
  citedOutlet?: string
  citedDomain?: string
  rumorSignal: RumorSignal
}

export interface DossierPacketHighlight {
  id: string
  articleUrl: string
  articleTitle: string
  quoteText: string
  note: string
  color: string
  sourceLabel?: string
  createdAt: string
}

export interface DossierPacketNote {
  id: string
  title: string
  content: string
  createdAt: string
}

export interface DossierPacketRumorSummary {
  topicId: string
  headline: string
  rumorDomain: RumorDomain
  effectiveState: RumorState
  beforeEvidence?: RumorEvidenceQuote
  afterEvidence?: RumorEvidenceQuote
  disclaimer: string
}

export interface DossierEvidencePacket {
  dossier: TopicDossier
  items: DossierItem[]
  sources: DossierPacketSource[]
  reprintCollapsedCount: number
  timeline: DossierPacketSource[]
  verifiableDifferences: VerifiableQuoteItem[]
  multiPerspectiveQuotes: VerifiableQuoteItem[]
  highlights: DossierPacketHighlight[]
  notes: DossierPacketNote[]
  rumorAlerts: DossierPacketRumorSummary[]
  hasUnverifiedOrDebunked: boolean
  drafts: DossierDraftRecord[]
  generatedAt: string
  disclaimer: string
}

export interface CreateDossierInput {
  title: string
  angleNote?: string
  targetPlatform?: DossierPlatform
  status?: DossierStatus
  tags?: string[]
  draftMarkdown?: string
}

export interface UpdateDossierInput {
  title?: string
  angleNote?: string
  targetPlatform?: DossierPlatform
  status?: DossierStatus
  tags?: string[]
  draftMarkdown?: string
}

export interface AddDossierItemInput {
  itemKind: DossierItemKind
  entityId: string
  title: string
  url?: string
  excerpt?: string
  userNote?: string
}

export interface DossierListFilter {
  status?: DossierStatus | 'all'
  targetPlatform?: DossierPlatform | 'all'
  query?: string
  limit?: number
}

export type SelfCheckSeverity = 'error' | 'warn' | 'info'
export type SelfCheckIssueKind =
  | 'invalid_citation_ref'
  | 'unverified_number_or_date'
  | 'missing_rumor_disclaimer'
  | 'unknown_time_assertion'

export interface SelfCheckIssue {
  id: string
  kind: SelfCheckIssueKind
  severity: SelfCheckSeverity
  message: string
  lineNumber?: number
  excerpt?: string
}

export interface SelfCheckReport {
  checkedAt: string
  passed: boolean
  issueCount: number
  errorCount: number
  warnCount: number
  issues: SelfCheckIssue[]
  stats: {
    citationRefsFound: number
    validCitationRefs: number
    availableSourceCount: number
    rumorAlertCount: number
  }
}

export interface DossierAiOutlineSection {
  heading: string
  points: string[]
  citedSourceIds: string[]
  citedHighlightIds: string[]
  needsVerification: boolean
}

export interface DossierAiOutlinePayload {
  aiNotice: string
  platform: DossierPlatform
  titleSuggestions: string[]
  leadHook: string
  sections: DossierAiOutlineSection[]
  rumorCaution?: string
  strippedHallucinatedIds: string[]
  markdown: string
}

export type FactCheckVerdict = 'supported' | 'conflict' | 'missing_evidence' | 'rumor_risk'

export interface DossierAiFactCheckClaim {
  claim: string
  verdict: FactCheckVerdict
  reason: string
  sourceId?: string
  sourceLabel?: string
  sourceSnippet?: string
  sourceUrl?: string
}

export interface DossierAiFactCheckPayload {
  aiNotice: string
  summary: string
  claims: DossierAiFactCheckClaim[]
  strippedHallucinatedIds: string[]
}

export interface DossierAiRunResult<T> {
  ok: boolean
  draftId?: string
  status: DossierDraftStatus
  providerId?: string
  model?: string
  tokensUsed?: number
  usageEstimated?: boolean
  durationMs?: number
  payload?: T
  errorCode?: string
  errorMessage?: string
}

export interface SiyuanVaultSettings {
  enabled?: boolean
  baseUrl?: string
  notebookId?: string
  notebookName?: string
  basePath?: string
  hasTokenConfigured?: boolean
}

export interface SiyuanNotebook {
  id: string
  name: string
  closed?: boolean
}

export interface SiyuanTestResult {
  ok: boolean
  version?: string
  notebooks?: SiyuanNotebook[]
  error?: string
}

export interface SiyuanExportResult {
  ok: boolean
  docId?: string
  docPath?: string
  notebookId?: string
  error?: string
}

export interface DossierBridge {
  list: (filter?: DossierListFilter) => Promise<DossierSummary[]>
  get: (dossierId: string) => Promise<TopicDossier | null>
  create: (input: CreateDossierInput) => Promise<TopicDossier>
  update: (dossierId: string, patch: UpdateDossierInput) => Promise<TopicDossier | null>
  delete: (dossierId: string) => Promise<{ ok: boolean }>
  addItem: (dossierId: string, input: AddDossierItemInput) => Promise<DossierItem | null>
  removeItem: (dossierId: string, itemId: string) => Promise<{ ok: boolean }>
  reorderItems: (dossierId: string, itemIds: string[]) => Promise<{ ok: boolean }>
  updateItemNote: (dossierId: string, itemId: string, userNote: string) => Promise<DossierItem | null>
  getPacket: (dossierId: string) => Promise<DossierEvidencePacket | null>
  listDrafts: (dossierId: string) => Promise<DossierDraftRecord[]>
  runAiOutline: (dossierId: string, platform?: DossierPlatform) => Promise<DossierAiRunResult<DossierAiOutlinePayload>>
  runAiFactCheck: (dossierId: string, draftMarkdown?: string) => Promise<DossierAiRunResult<DossierAiFactCheckPayload>>
  abortAi: (dossierId: string) => Promise<{ ok: boolean }>
  exportVault: (dossierId: string, customMarkdown?: string) => Promise<import('./r8').VaultExportResult>
  saveTextFile: (req: {
    title: string
    content: string
    suggestedFilename: string
    filterName: string
    extensions: string[]
  }) => Promise<import('./r8').VaultExportResult>
  savePngCards: (req: {
    singleFile?: boolean
    folderHint: string
    cards: Array<{ filename: string; dataUrl: string }>
  }) => Promise<{ ok: boolean; canceled?: boolean; directory?: string; savedCount?: number; files?: string[]; error?: string }>
  writeRichClipboard: (payload: { html: string; text: string }) => Promise<{ ok: boolean; error?: string }>
  siyuanSaveToken: (token: string) => Promise<{ ok: boolean; masked?: string; error?: string }>
  siyuanDeleteToken: () => Promise<{ ok: boolean }>
  siyuanTestConnection: (baseUrl?: string) => Promise<SiyuanTestResult>
  siyuanListNotebooks: (baseUrl?: string) => Promise<{ ok: boolean; notebooks: SiyuanNotebook[]; error?: string }>
  siyuanExportDossier: (req: {
    dossierId: string
    markdown?: string
    baseUrl?: string
    notebookId?: string
    basePath?: string
  }) => Promise<SiyuanExportResult>
}
