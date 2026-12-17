/**
 * The limits the server keeps on every document's lines and texts (core/limits.go), so a form
 * refuses what the server would. Every document form takes its limits from here.
 */
export const documentLimits = {
  lines: 500,
  /** Descriptions, memos and notes. */
  longText: 500,
  /** References quoted from another party's document, e.g. a Customer's PO number. */
  shortText: 100,
} as const;
