// Drafts of 60 worst-case lines for the forms of Kas & Bank, Jurnal Umum, and Saldo Awal Piutang.
import {
  type Schemas,
  account,
  customer,
  huge,
  idr,
  me,
  settlement,
  unbroken,
} from '../fixtures.ts';
import { bankAccount } from './records.ts';
import { costCenter, disbursement, journal, opening } from './documents.ts';

export const creator: Schemas['Me'] = {
  ...me,
  permissions: [
    ...me.permissions,
    'cash_disbursement.create',
    'cash_disbursement.submit',
    'cash_transfer.create',
    'cash_transfer.submit',
    'customer_refund.create',
    'customer_refund.submit',
    'manual_journal.create',
    'manual_journal.submit',
    'opening_receivable.create',
    'opening_receivable.submit',
  ],
};
export const worstJournal: Schemas['ManualJournal'] = {
  ...journal,
  id: '0190f1d2-0000-7000-8000-00000000a810',
  status: 'DRAFT',
  number: undefined,
  lines: Array.from({ length: 60 }, (_, index) => ({
    incomplete: false,
    account: account('6201', unbroken),
    account_type: 'EXPENSE' as const,
    side: index % 2 === 0 ? ('DEBIT' as const) : ('CREDIT' as const),
    // The sides differ, so the bar says which is heavier.
    amount: index === 0 ? '1' : huge,
    memo: unbroken,
    cost_center: costCenter,
  })),
  total_debit: huge,
  total_credit: huge,
};
export const worstOpening: Schemas['OpeningReceivable'] = {
  ...opening,
  id: '0190f1d2-0000-7000-8000-00000000a411',
  status: 'DRAFT',
  number: undefined,
  lines: Array.from({ length: 60 }, (_, index) => ({
    id: `0190f1d2-0000-7000-8000-0000000b${String(index).padStart(4, '0')}`,
    line_no: index + 1,
    customer: { ...customer, name: unbroken },
    invoice_number: unbroken,
    invoice_date: '2025-11-20',
    due_date: '2025-12-20',
    outstanding_amount: huge,
    estimated_pph23: huge,
    settlement,
  })),
};
export const worstDisbursement: Schemas['CashDisbursement'] = {
  ...disbursement,
  id: '0190f1d2-0000-7000-8000-00000000a610',
  status: 'DRAFT',
  number: undefined,
  lines: Array.from({ length: 60 }, (_, index) => ({
    line_no: index + 1,
    incomplete: false,
    account: account('6201', unbroken),
    account_type: 'EXPENSE' as const,
    side: index % 2 === 0 ? ('DEBIT' as const) : ('CREDIT' as const),
    amount: huge,
    description: unbroken,
    cost_center: costCenter,
  })),
  net_total: huge,
};
export const instead = {
  '/api/v1/me': creator,
  [`/api/v1/cash-disbursements/${worstDisbursement.id}`]: worstDisbursement,
  [`/api/v1/manual-journals/${worstJournal.id}`]: worstJournal,
  [`/api/v1/opening-receivables/${worstOpening.id}`]: worstOpening,
  '/api/v1/customer-refunds/form-options': {
    currency: idr,
    customers: [customer],
    cash_accounts: [bankAccount],
  },
};
