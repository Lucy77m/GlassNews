import type {
  DossierEvidencePacket,
  SelfCheckIssue,
  SelfCheckReport,
} from '../contracts/dossier'

const CITATION_REF_REGEX = /\[(\d+)\](?!\()/g
const RUMOR_NOTICE_REGEX =
  /未经本应用独立核实|未证实|已辟谣|公开线索汇总|核查提示|风险提示|待核实|unverified|debunked/i
const NUMBER_OR_DATE_REGEX =
  /(?:\d{4}年\d{1,2}月(?:\d{1,2}日)?|\d{4}-\d{2}-\d{2}|\d+(?:\.\d+)?%|(?:\$|¥|￥|€)\s*\d+(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:亿|万|百万|十亿|million|billion|trillion))/gi
const PUB_TIME_ASSERTION_REGEX =
  /(?:发布于\s*\d{4}|于\s*\d{4}年\d{1,2}月.{0,8}发布|published\s+(?:on|at)\s+\d{4})/i
const UNKNOWN_TIME_CAVEAT_REGEX = /观测于|首次观测|发布时间未知|时间未知|unknown|observed/i

function corpusContains(corpus: string, token: string): boolean {
  return token.length > 0 && corpus.indexOf(token) >= 0
}

function normalizeTokenForCorpus(token: string): string {
  return token.replace(/[\s,]/g, '').toLowerCase()
}

function buildEvidenceCorpus(packet: DossierEvidencePacket): string {
  const parts: string[] = [
    packet.dossier.title,
    packet.dossier.angleNote,
  ]
  for (const source of packet.sources) {
    parts.push(
      source.title,
      source.excerpt,
      source.sourceLabel,
      source.publishedAt ?? '',
      source.observedAt ?? '',
    )
  }
  for (const highlight of packet.highlights) {
    parts.push(highlight.articleTitle, highlight.quoteText, highlight.note)
  }
  for (const note of packet.notes) {
    parts.push(note.title, note.content)
  }
  for (const diff of packet.verifiableDifferences) {
    parts.push(
      diff.quote ?? '',
      diff.label ?? '',
      diff.beforeValue ?? '',
      diff.afterValue ?? '',
      diff.beforeSnippet ?? '',
      diff.afterSnippet ?? '',
    )
  }
  for (const q of packet.multiPerspectiveQuotes) {
    parts.push(q.quote ?? '', q.label ?? '')
  }
  return normalizeTokenForCorpus(parts.join('\n'))
}

const REFERENCE_HEADING_REGEX =
  /^#{1,4}\s*(?:\d+\.\s*)?(?:参考来源|参考信源|引用来源|信源列表|透明来源尾注|简介\s*\/\s*置顶评论参考来源清单|References|Sources|置顶评论)/i

function isReferenceSectionHeading(line: string): boolean {
  const trimmed = line.trim()
  return (
    REFERENCE_HEADING_REGEX.test(trimmed) ||
    /^[-*]\s*\[\d+\]/.test(trimmed) ||
    /^\[\d+\]\s+\S/.test(trimmed)
  )
}

/**
 * Pure deterministic zero-AI pre-publish self-check for a dossier draft.
 * Checks:
 * 1. `[n]` citation bounds against `packet.sources.length`
 * 2. Concrete numbers/percentages/dates not found in the evidence corpus
 * 3. Missing rumor/debunk notice when `packet.hasUnverifiedOrDebunked` is true
 * 4. Asserting a publication date on a source whose `timeBasis` is neither `'source-published'` nor `'source-updated'`
 */
export function runDossierSelfCheck(
  draftMarkdown: string,
  packet: DossierEvidencePacket,
): SelfCheckReport {
  const text = String(draftMarkdown ?? '')
  const lines = text.split(/\r?\n/)
  const issues: SelfCheckIssue[] = []
  let issueSeq = 1
  const nextId = () => `chk-${issueSeq++}`

  const maxRef = packet.sources.length
  const unknownTimeRefs = new Set(
    packet.sources
      .filter((s) => s.timeBasis !== 'source-published' && s.timeBasis !== 'source-updated')
      .map((s) => s.refIndex),
  )

  let citationRefsFound = 0
  let validCitationRefs = 0
  let inCodeFence = false
  let inReferenceSection = false
  const corpus = buildEvidenceCorpus(packet)
  const flaggedNumbers = new Set<string>()

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    const lineNumber = i + 1
    const trimmed = line.trim()

    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence
      continue
    }
    if (inCodeFence || !trimmed) continue

    if (REFERENCE_HEADING_REGEX.test(trimmed)) {
      inReferenceSection = true
      continue
    }
    if (/^#{1,2}\s+/.test(trimmed) && !isReferenceSectionHeading(trimmed)) {
      inReferenceSection = false
    }

    const lineRefs: number[] = []
    CITATION_REF_REGEX.lastIndex = 0
    let refMatch: RegExpExecArray | null
    while ((refMatch = CITATION_REF_REGEX.exec(line)) !== null) {
      const refNum = Number(refMatch[1])
      citationRefsFound += 1
      lineRefs.push(refNum)
      if (refNum >= 1 && refNum <= maxRef) {
        validCitationRefs += 1
      } else {
        issues.push({
          id: nextId(),
          kind: 'invalid_citation_ref',
          severity: 'error',
          message: `引用编号 [${refNum}] 超出当前选题单信源范围（共 ${maxRef} 条信源）`,
          lineNumber,
          excerpt: trimmed.slice(0, 120),
        })
      }
    }

    if (inReferenceSection || isReferenceSectionHeading(trimmed)) {
      continue
    }

    // Check unknown-time publication date assertions on lines citing unknown-time sources
    if (
      lineRefs.some((n) => unknownTimeRefs.has(n)) &&
      PUB_TIME_ASSERTION_REGEX.test(line) &&
      !UNKNOWN_TIME_CAVEAT_REGEX.test(line)
    ) {
      const offendingRefs = lineRefs.filter((n) => unknownTimeRefs.has(n))
      issues.push({
        id: nextId(),
        kind: 'unknown_time_assertion',
        severity: 'warn',
        message: `信源 ${offendingRefs.map((n) => `[${n}]`).join('、')} 的原始发布时间未知，请改用“首次观测于”而非断言发布时间`,
        lineNumber,
        excerpt: trimmed.slice(0, 120),
      })
    }

    // Check concrete numbers/dates against evidence corpus (skip URLs & headings)
    if (!/^#{1,6}\s/.test(trimmed)) {
      const lineWithoutUrls = line.replace(/https?:\/\/\S+/gi, ' ')
      NUMBER_OR_DATE_REGEX.lastIndex = 0
      let numMatch: RegExpExecArray | null
      while ((numMatch = NUMBER_OR_DATE_REGEX.exec(lineWithoutUrls)) !== null) {
        const rawToken = numMatch[0].trim()
        const normalized = normalizeTokenForCorpus(rawToken)
        if (!normalized || flaggedNumbers.has(normalized)) continue
        if (!corpusContains(corpus, normalized)) {
          flaggedNumbers.add(normalized)
          issues.push({
            id: nextId(),
            kind: 'unverified_number_or_date',
            severity: 'warn',
            message: `数字或日期「${rawToken}」未在当前选题单的信源摘录、高亮或笔记中找到原文出处，请人工复核`,
            lineNumber,
            excerpt: trimmed.slice(0, 120),
          })
        }
      }
    }
  }

  if (packet.hasUnverifiedOrDebunked && !RUMOR_NOTICE_REGEX.test(text)) {
    issues.push({
      id: nextId(),
      kind: 'missing_rumor_disclaimer',
      severity: 'error',
      message: `当前选题单包含未证实或已辟谣议题（${packet.rumorAlerts.length} 项），草稿缺少中立核查/辟谣提示`,
    })
  }

  const errorCount = issues.filter((item) => item.severity === 'error').length
  const warnCount = issues.filter((item) => item.severity === 'warn').length

  return {
    checkedAt: new Date().toISOString(),
    passed: errorCount === 0,
    issueCount: issues.length,
    errorCount,
    warnCount,
    issues,
    stats: {
      citationRefsFound,
      validCitationRefs,
      availableSourceCount: maxRef,
      rumorAlertCount: packet.rumorAlerts.length,
    },
  }
}
