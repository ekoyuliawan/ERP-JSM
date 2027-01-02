// Rekonsiliasi Bank, and Bukti Potong beside it (#286).
import { idr, me } from '../fixtures.ts';
import { journalsOfDocuments } from './reports.ts';
import { bankAccount, reconciliation, reconciliationSummary } from './records.ts';

export const reconciliationAnswers = {
  '/api/v1/me': {
    ...me,
    permissions: [
      ...me.permissions,
      'bank_reconciliation.read',
      'bank_reconciliation.create',
      'bank_reconciliation.post',
      'bank_reconciliation.void',
    ],
  },
  '/api/v1/bank-reconciliations': {
    items: [reconciliationSummary],
    total: 1,
    currency: idr,
  },
  '/api/v1/bank-reconciliations/form-options': { cash_accounts: [bankAccount] },
  [`/api/v1/bank-reconciliations/${reconciliation.id}`]: reconciliation,
};

/** The same Draf with a line of each kind of document, its party's name 31 letters long. */
export const namedReconciliationAnswers = {
  ...reconciliationAnswers,
  [`/api/v1/bank-reconciliations/${reconciliation.id}`]: {
    ...reconciliation,
    lines: journalsOfDocuments.map(({ number, description }, index) => ({
      id: `0190f1d2-0000-7000-8000-000000d${String(index + 1).padStart(5, '0')}`,
      entry_date: '2026-03-20',
      source_type: 'MANUAL_JOURNAL',
      source_number: number,
      description,
      side: index % 2 === 0 ? 'DEBIT' : 'CREDIT',
      amount: '248501250',
      is_ticked: true,
    })),
  },
};

/** A Draf saved with nothing left to tick, read by one who may not Selesai it. */
export const balancedReconciliationAnswers = {
  ...reconciliationAnswers,
  '/api/v1/me': {
    ...me,
    permissions: [...me.permissions, 'bank_reconciliation.read', 'bank_reconciliation.create'],
  },
  [`/api/v1/bank-reconciliations/${reconciliation.id}`]: {
    ...reconciliation,
    statement_balance: reconciliation.book_balance,
    difference: '0',
    lines: reconciliation.lines.map((line) => ({ ...line, is_ticked: true })),
  },
};
