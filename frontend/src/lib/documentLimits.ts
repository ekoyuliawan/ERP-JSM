/**
 * The limits the server keeps on every document's lines and texts and on the masters' names
 * and addresses (core/limits.go), and on a bank account number (finance/cash_accounts.go), so a
 * form refuses what the server would. Every form takes its limits from here.
 */
export const documentLimits = {
  lines: 500,
  /** Descriptions, memos, notes and billing addresses. */
  longText: 500,
  /** Master names, and references quoted from another party's document, e.g. a PO number. */
  shortText: 100,
  accountNumber: 30,
} as const;
