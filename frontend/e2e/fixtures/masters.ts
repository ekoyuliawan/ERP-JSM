// The masters (#283, #441), with short records and with records as bad as they get.
import { type Schemas, account, huge, idr, me, unbroken, user } from '../fixtures.ts';
import { note } from './documents.ts';
import { cashAccounts, holding } from './responses.ts';
import { messages } from '../../src/lib/messages/index.ts';

export const audit = { version: 1, updated_at: '2026-04-01T02:00:00Z', updated_by: user };
/** A Pelanggan and a Vendor also say who made them. */
const made = { created_at: '2026-01-05T02:00:00Z', created_by: user };
export const id = (kind: string, index: number) =>
  `0190f1d2-0000-7000-8000-0000${kind}${String(index).padStart(4, '0')}`;
export const term = { id: id('0d00', 30), name: 'Net 30', net_days: 30 };
export const revenue = account('4101', 'Pendapatan Jasa');
export const taxRef = { id: id('0d00', 12), code: 'PPN12', name: 'PPN 12%', is_active: true };

/** The list of each master, holding the records `named` gives, the second one Nonaktif. */
export const lists = (named: (index: number, name: string) => { code: string; name: string }) => {
  const of = <Extra>(kind: string, names: string[], extra: (index: number) => Extra) =>
    names.map((name, index) => ({
      ...audit,
      ...named(index, name),
      ...extra(index),
      id: id(kind, index),
      is_active: index !== 1,
    }));
  const page = <Item>(items: Item[]) => ({ items, total: items.length });
  const customers: Schemas['CustomerPage'] = page(
    of(
      '0c00',
      ['PT Sinar Jaya', 'CV Lama Abadi', 'PT Perkebunan Agro Sejahtera Kalimantan Tengah'],
      () => ({
        ...made,
        billing_address: 'Jl. Gatot Subroto 1, Jakarta',
        npwp: '0012345678901000',
        payment_term: term,
        withholds_pph23: false,
        vat_collector: 'NONE',
      }),
    ),
  );
  const vendors: Schemas['VendorPage'] = page(
    of(
      '0a10',
      ['PT Mitra Teknik Abadi', 'Budi Santoso', 'Dinas Perhubungan Provinsi Kalimantan Tengah'],
      (index) => ({
        ...made,
        vendor_type: (['COMPANY', 'INDIVIDUAL', 'GOVERNMENT'] as const)[index] ?? 'COMPANY',
        npwp: '0012345678901000',
        is_pkp: index === 0,
        payment_term: term,
      }),
    ),
  );
  const items: Schemas['ItemPage'] = page(
    of(
      '0b00',
      ['Jasa Satuan Pengamanan', 'Jasa Kebersihan Gedung', 'Jasa Pengemudi Operasional'],
      () => ({
        item_type: 'SERVICE' as const,
        unit: 'Orang',
        revenue_account: revenue,
        default_tax_code: taxRef,
      }),
    ),
  );
  const terms: Schemas['PaymentTermPage'] = page(
    of('0d00', ['Net 30', '2/10 Net 30', 'Tunai'], (index) => ({
      net_days: index === 2 ? 0 : 30,
      ...(index === 1 ? { discount_percent: '2.000000', discount_days: 10 } : {}),
    })),
  );
  const costCenters: Schemas['CostCenterPage'] = page(
    of('0e00', ['Operasional Jakarta', 'Gudang Cakung', 'Kantor Pusat'], () => ({})),
  );
  const taxCodes: Schemas['TaxCodePage'] = page(
    of('0a00', ['PPN 12% DPP 11/12', 'PPN 11%', 'PPN 12% dan PPh 23'], () => ({
      dpp_numerator: 11,
      dpp_denominator: 12,
      ppn_rate: '0.120000',
      pph23_rate: '0.020000',
    })),
  );
  return { customers, vendors, items, terms, costCenters, taxCodes };
};

export const short = lists((index, name) => ({
  code: ['SINAR', 'LAMA', 'AGRO'][index] ?? name,
  name,
}));
// A code and a name with no space to turn at, on every row.
const bad = lists((index) => ({
  code: `${unbroken.slice(0, 40)}${String(index)}`,
  name: unbroken,
}));
// What a page of a Pelanggan or a Vendor also shows, each at the most it takes.
const by = { ...user, name: unbroken };
const longest = { created_by: by, updated_by: by };
const address = `${unbroken} `.repeat(5).slice(0, 500);
export const worst = {
  ...bad,
  customers: {
    ...bad.customers,
    items: bad.customers.items.map((each) => ({
      ...each,
      ...longest,
      billing_address: address,
      nitku: '0012345678901000000000',
    })),
  },
  vendors: {
    ...bad.vendors,
    items: bad.vendors.items.map((each) => ({
      ...each,
      ...longest,
      address,
      nitku: '0012345678901000000000',
      bank_name: unbroken,
      bank_account_number: '9'.repeat(30),
      bank_account_holder: unbroken,
    })),
  },
};
// A Termin pembayaran is named by its name alone.
export const worstTerms = lists((index) => ({
  code: unbroken.slice(index),
  name: unbroken.slice(index),
})).terms;

export const accounts = (balance: string, name?: string): Schemas['CashAccountPage'] =>
  cashAccounts(
    ['BCA Operasional', 'Mandiri Penampungan Gaji', 'Kas Kecil Cabang Surabaya'].map(
      (each, index) => ({
        ...holding(String(index + 1), name ?? each, balance, index !== 1),
        bank_name: name ?? 'BCA',
        account_number: '1234567890',
        account_holder: name ?? 'PT JSM',
      }),
    ),
  );

export const credit: Schemas['CustomerCredit'] = {
  currency: idr,
  available: '9998715459998.5',
  pending_refunds: [],
  sources: [
    {
      kind: 'CREDIT_NOTE',
      document_id: note.id,
      number: 'NK/2026/03/0001',
      document_date: '2026-03-20',
      amount: '450000',
      used: '0',
      available: '450000',
      uses: [],
    },
    {
      kind: 'CUSTOMER_PAYMENT',
      document_id: id('0f00', 1),
      number: 'BKM/2026/03/0001',
      document_date: '2026-03-25',
      amount: huge,
      used: '1284990000.5',
      available: '9998715009998.5',
      uses: [
        {
          kind: 'CUSTOMER_PAYMENT',
          document_id: id('0f00', 2),
          number: 'BKM/2026/04/0002',
          amount: '1284990000.5',
        },
      ],
    },
  ],
};
export const answers = (
  from: typeof short,
  terms = from.terms,
  cash = accounts('1284990000.5'),
) => ({
  '/api/v1/me': {
    ...me,
    permissions: [
      ...me.permissions,
      'cash_account.create',
      'cash_account.update',
      // Each Rekening Kas/Bank links to its Buku Besar only for a User who reads the ledger.
      'journal_entry.read',
      'item.read',
      'item.create',
      'item.update',
      'payment_term.read',
      'payment_term.create',
      'payment_term.update',
      'cost_center.read',
      'cost_center.create',
      'cost_center.update',
      'tax_code.read',
      'tax_code.create',
      'tax_code.update',
    ],
  },
  '/api/v1/customers': from.customers,
  '/api/v1/customers/form-options': { payment_terms: [term] },
  '/api/v1/vendors': from.vendors,
  ...Object.fromEntries(from.customers.items.map((each) => [`/api/v1/customers/${each.id}`, each])),
  ...Object.fromEntries(from.vendors.items.map((each) => [`/api/v1/vendors/${each.id}`, each])),
  '/api/v1/vendors/form-options': { payment_terms: [term] },
  '/api/v1/items': from.items,
  '/api/v1/items/form-options': { revenue_accounts: [revenue], tax_codes: [taxRef] },
  '/api/v1/payment-terms': terms,
  '/api/v1/cost-centers': from.costCenters,
  '/api/v1/tax-codes': from.taxCodes,
  '/api/v1/cash-accounts': cash,
  '/api/v1/cash-accounts/form-options': { accounts: [account('1103', 'Bank Mandiri')] },
  ...Object.fromEntries(
    from.customers.items.map((each) => [`/api/v1/customers/${each.id}/credit`, credit]),
  ),
});

export const masters = [
  { path: '/sales/customers', text: messages.customers },
  { path: '/purchasing/vendors', text: messages.vendors },
  { path: '/sales/items', text: messages.items },
  { path: '/sales/payment-terms', text: messages.paymentTerms },
  { path: '/finance/cost-centers', text: messages.costCenters },
  { path: '/finance/tax-codes', text: messages.taxCodes },
  { path: '/cash-bank/accounts', text: messages.cashAccounts },
];
