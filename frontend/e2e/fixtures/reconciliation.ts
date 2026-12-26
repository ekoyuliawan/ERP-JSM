// Rekonsiliasi Bank, and Bukti Potong beside it (#286).
import { idr, me } from '../fixtures.ts';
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
