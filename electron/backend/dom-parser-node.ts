import { parseHTML } from 'linkedom'
import {
  hasRegisteredHtmlDocumentParser,
  registerHtmlDocumentParser,
  type HtmlDocumentLike,
} from '../../src/core/dom-parser'

/**
 * Node / Electron runtime HTML parser registration using linkedom.
 * NEVER import this file from src/core/ or src/mobile/!
 */
export function ensureNodeHtmlParser(): void {
  if (hasRegisteredHtmlDocumentParser()) return
  registerHtmlDocumentParser((html: string) => {
    const { document } = parseHTML(html)
    return document as unknown as HtmlDocumentLike
  })
}

ensureNodeHtmlParser()
