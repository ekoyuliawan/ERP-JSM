// A Draf Tagihan Vendor of 60 worst-case lines, and what its form is answered with (#523).
import { type Schemas, huge, idr, longName, me, unbroken } from '../fixtures.ts';
import { apBill, costCenter, longAccount, vendor } from './documents.ts';
import { taxRule } from './invoiceForms.ts';

export const buyer: Schemas['Me'] = {
  ...me,
  permissions: [
    ...me.permissions,
    'ap_bill.read',
    'ap_bill.create',
    'ap_bill.submit',
    'vendor_deposit.read',
  ],
};

const person: Schemas['APBillFormOptions']['vendors'][number] = {
  ...vendor,
  name: unbroken,
  vendor_type: 'INDIVIDUAL',
  is_pkp: true,
  payment_term: { id: '0190f1d2-0000-7000-8000-0000000d0030', name: longName, net_days: 30 },
};

export const options: Schemas['APBillFormOptions'] = {
  currency: idr,
  vendors: [person],
  accounts: [longAccount],
  deduction_accounts: [longAccount],
  tax_codes: [{ ...taxRule, pph23_rate: '0.02' }],
  cost_centers: [{ ...costCenter, code: unbroken.slice(0, 20), name: longName }],
};

const taxCode = { id: taxRule.id, code: taxRule.code, name: taxRule.name, is_active: true };

const firstLine = apBill.lines[0];

/** Every line's PPN and PPh 23 differ from what is worked out, so each says so. */
const lines: Schemas['APBill']['lines'] = Array.from({ length: 60 }, (_, index) => ({
  ...firstLine,
  line_no: index + 1,
  description: unbroken,
  account: longAccount,
  quantity: '1',
  unit_price: index === 0 ? huge : '1000000',
  amount: index === 0 ? huge : '1000000',
  tax_code: taxCode,
  ppn_amount: index === 0 ? huge : '1',
  pph23_amount: index === 0 ? huge : '1',
  ppn_overridden: true,
  pph23_overridden: true,
  cost_center: options.cost_centers[0],
}));

export const openDeposits: Schemas['OpenVendorDeposit'][] = [
  {
    id: '0190f1d2-0000-7000-8000-00000000b401',
    number: 'UMV/2026/03/0001',
    vendor_bill_number: 'DP/2026/007',
    description: unbroken,
    posting_date: '2026-03-01',
    paid_on: '2026-03-05',
    amount: huge,
    ppn_amount: huge,
    pph23_amount: huge,
    remaining: huge,
    remaining_ppn: huge,
    remaining_pph23: huge,
  },
];

export const worstBill: Schemas['APBill'] = {
  ...apBill,
  id: '0190f1d2-0000-7000-8000-00000000a1b0',
  status: 'DRAFT',
  number: undefined,
  vendor: { id: vendor.id, code: vendor.code, name: unbroken },
  vendor_bill_number: unbroken.slice(0, 50),
  lines,
  deductions: [
    { incomplete: false, line_no: 1, description: unbroken, account: longAccount, amount: huge },
    { incomplete: false, line_no: 2, description: 'Retensi', account: longAccount, amount: huge },
  ],
  total_deductions: huge,
  deposits: [
    {
      vendor_deposit_id: '0190f1d2-0000-7000-8000-00000000b401',
      number: 'UMV/2026/03/0001',
      vendor_bill_number: 'DP/2026/007',
      amount: huge,
      ppn_amount: huge,
      pph23_amount: huge,
    },
  ],
  duplicates: [
    {
      id: '0190f1d2-0000-7000-8000-00000000b009',
      draft_code: 'DRAFT-0009',
      number: 'TV/2026/03/0001',
      status: 'POSTED',
      kind: 'AP_BILL',
    },
  ],
};

export const instead = {
  '/api/v1/me': buyer,
  '/api/v1/ap-bills/form-options': options,
  '/api/v1/ap-bills/open-deposits': { items: openDeposits },
  [`/api/v1/ap-bills/${worstBill.id}`]: worstBill,
};

// An ordinary Draf of seven lines, as on the 4B picture Tagihan-1280 (#569): the form of every day,
// on the short window of a laptop. The Vendor has an NPWP, and a Uang Muka left to deduct, whose
// button and note take their room too.
const usualVendor: Schemas['APBillFormOptions']['vendors'][number] = {
  ...person,
  ...vendor,
  vendor_type: 'COMPANY',
  npwp: '0098765432101000',
  payment_term: {
    id: '0190f1d2-0000-7000-8000-0000000d0031',
    name: 'Net 30',
    net_days: 30,
    discount_percent: '2',
    discount_days: 10,
  },
};

const usualDeposit: Schemas['OpenVendorDeposit'] = {
  id: '0190f1d2-0000-7000-8000-00000000b402',
  number: 'UMV/2026/03/0002',
  vendor_bill_number: 'DP/2026/008',
  description: 'Uang muka seragam',
  posting_date: '2026-03-01',
  paid_on: '2026-03-05',
  amount: '12000000',
  ppn_amount: '1320000',
  pph23_amount: '0',
  remaining: '12000000',
  remaining_ppn: '1320000',
  remaining_pph23: '0',
};

export const usualBill: Schemas['APBill'] = {
  ...apBill,
  id: '0190f1d2-0000-7000-8000-00000000a1b1',
  status: 'DRAFT',
  number: undefined,
  tax_invoice: {
    number: '04002600031127754',
    date: '2026-03-10',
    first_date: '2026-03-10',
    recorded_at: '2026-03-12T09:00:00+07:00',
    recorded_by: { id: buyer.id, email: buyer.email, name: buyer.name },
  },
  lines: Array.from({ length: 7 }, (_, index) => ({ ...firstLine, line_no: index + 1 })),
};

export const usual = {
  '/api/v1/me': buyer,
  '/api/v1/ap-bills/form-options': {
    ...options,
    vendors: [usualVendor],
    cost_centers: [costCenter],
  },
  '/api/v1/ap-bills/open-deposits': { items: [usualDeposit] },
  [`/api/v1/ap-bills/${usualBill.id}`]: usualBill,
};
