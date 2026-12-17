import './dom-parser-node'

/**
 * Desktop compatibility re-export of pure TS article block extractor.
 * Importing this file in Node/Electron ensures linkedom is registered as the HTML parser.
 */
export {
  blocksToPlainText,
  cleanInlineText,
  collectBlocksFromNode,
  extractArticleBlocksFromHtml,
  htmlFragmentToBlocks,
  type ExtractedArticlePayload,
  type LinkedomElementLike,
} from '../../src/core/article-extractor-pure'
