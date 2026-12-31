// `npm run walk:seed`: the data a walk starts from, entered through the API, so every rule of the
// application still checks it. All of it is made up. Run it once, on a new database; when a chart
// of accounts is already there, its accounts, mappings, rekening and opening balances are kept and
// only the rest is added.
import createClient from 'openapi-fetch';

import type { components, paths } from '../../src/lib/api/schema.d.ts';
import { base, password, users } from './shared.ts';

type Schemas = components['schemas'];

/** One signed-in User's API client. */
async function signIn(email: string, secret: string) {
  const client = createClient<paths>({ baseUrl: base });
  let cookie = '';
  client.use({
    onRequest({ request }) {
      request.headers.set('origin', base);
      request.headers.set('cookie', cookie);
      return request;
    },
    onResponse({ response }) {
      for (const set of response.headers.getSetCookie()) cookie = set.split(';')[0] ?? cookie;
    },
  });
  must(await client.POST('/api/v1/auth/login', { body: { email, password: secret } }));
  return client;
}

function must<T>(result: { data?: T; error?: unknown; response: Response }): T {
  if (!result.response.ok) {
    const { pathname } = new URL(result.response.url);
    throw new Error(
      `${pathname}: ${String(result.response.status)} ${JSON.stringify(result.error)}`,
    );
  }
  return result.data as T;
}

const api = await signIn(users.admin.email, password);
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const year = Number(today.slice(0, 4));
const goLive = `${today.slice(0, 7)}-01`;

const settings = must(await api.GET('/api/v1/company-settings'));
must(
  await api.PUT('/api/v1/company-settings', {
    body: {
      legal_name: settings.legal_name,
      npwp: settings.npwp,
      address: 'Jl. Contoh Raya 1, Jakarta',
      signatory_name: 'Sari Contoh',
      signatory_title: 'Direktur',
      signing_city: 'Jakarta',
      payment_instructions: 'Bank Contoh 000111222 a.n. PT Uji Siklus',
      fiscal_year_start_month: settings.fiscal_year_start_month,
      version: settings.version,
    },
  }),
);

const years = must(await api.GET('/api/v1/fiscal-years'));
for (const startYear of [year, year + 1]) {
  if (!years.items.some((item) => item.start_date.startsWith(String(startYear))))
    must(await api.POST('/api/v1/fiscal-years', { body: { start_year: startYear } }));
}

const chart = [
  ['1101', 'Kas Kecil', 'ASSET', 'CASH_AND_CASH_EQUIVALENTS'],
  ['1102', 'Bank Operasional', 'ASSET', 'CASH_AND_CASH_EQUIVALENTS'],
  ['1201', 'Piutang Usaha', 'ASSET', 'TRADE_RECEIVABLES', 'AR_TRADE'],
  ['1301', 'PPN Masukan', 'ASSET', 'PREPAID_TAXES', 'PPN_IN'],
  ['1302', 'PPh 23 Dibayar di Muka', 'ASSET', 'PREPAID_TAXES', 'PPH23_PREPAID'],
  ['1401', 'Uang Muka Pembelian', 'ASSET', 'OTHER_CURRENT_ASSETS', 'PURCHASE_DEPOSIT'],
  ['2101', 'Utang Usaha', 'LIABILITY', 'TRADE_PAYABLES', 'AP_TRADE'],
  ['2201', 'PPN Keluaran', 'LIABILITY', 'TAXES_PAYABLE', 'PPN_OUT'],
  ['2202', 'Utang PPh 23', 'LIABILITY', 'TAXES_PAYABLE', 'PPH23_PAYABLE'],
  ['2301', 'Uang Muka Penjualan', 'LIABILITY', 'UNEARNED_REVENUE', 'SALES_DEPOSIT'],
  ['3101', 'Modal Disetor', 'EQUITY', 'SHARE_CAPITAL'],
  ['3201', 'Saldo Laba', 'EQUITY', 'RETAINED_EARNINGS', 'RETAINED_EARNINGS'],
  ['3901', 'Ekuitas Saldo Awal', 'EQUITY', 'OTHER_EQUITY', 'OPENING_BALANCE_EQUITY'],
  ['4101', 'Pendapatan Jasa', 'REVENUE', 'REVENUE'],
  ['4201', 'Potongan Penjualan', 'REVENUE', 'REVENUE', 'SALES_DISCOUNT'],
  ['6101', 'Beban Operasional', 'EXPENSE', 'GENERAL_AND_ADMINISTRATIVE_EXPENSES'],
  ['7101', 'Potongan Pembelian', 'REVENUE', 'OTHER_INCOME', 'PURCHASE_DISCOUNT'],
] as const satisfies readonly (readonly [
  string,
  string,
  Schemas['AccountType'],
  Schemas['ReportLineCode'],
  Schemas['AccountMappingCode']?,
])[];

const freshChart = must(await api.GET('/api/v1/accounts')).items.length === 0;
const accounts = new Map<string, string>();
if (freshChart) {
  for (const [code, name, type, line, mapping] of chart) {
    const account = must(
      await api.POST('/api/v1/accounts', {
        body: {
          code,
          name,
          account_type: type,
          report_line: line,
          is_postable: true,
          is_cost_center_required: false,
          is_project_required: false,
        },
      }),
    );
    accounts.set(code, account.id);
    if (mapping)
      must(
        await api.PUT('/api/v1/account-mappings/{code}', {
          params: { path: { code: mapping } },
          body: { account_id: account.id, version: 0 },
        }),
      );
  }
} else {
  const collect = (nodes: Schemas['AccountTreeNode'][]) => {
    for (const node of nodes) {
      accounts.set(node.account.code, node.account.id);
      collect(node.children);
    }
  };
  collect(must(await api.GET('/api/v1/accounts')).items);
}
function account(code: string) {
  const id = accounts.get(code);
  if (id === undefined) throw new Error(`Akun ${code} tidak ada`);
  return id;
}

if (freshChart) {
  must(
    await api.POST('/api/v1/cash-accounts', {
      body: { code: 'KAS', name: 'Kas Kecil', kind: 'CASH', account_id: account('1101') },
    }),
  );
  must(
    await api.POST('/api/v1/cash-accounts', {
      body: {
        code: 'BANK',
        name: 'Bank Operasional',
        kind: 'BANK',
        account_id: account('1102'),
        bank_name: 'Bank Contoh',
        account_number: '000111222',
        account_holder: 'PT Uji Siklus',
      },
    }),
  );
}

const ppn = must(
  await api.POST('/api/v1/tax-codes', {
    body: {
      code: 'PPN12',
      name: 'PPN 12% DPP 11/12',
      dpp_numerator: 11,
      dpp_denominator: 12,
      ppn_rate: '0.12',
      pph23_rate: '0',
    },
  }),
);
const service = must(
  await api.POST('/api/v1/tax-codes', {
    body: {
      code: 'PPN12-PPH23',
      name: 'PPN 12% DPP 11/12 dan PPh 23',
      dpp_numerator: 11,
      dpp_denominator: 12,
      ppn_rate: '0.12',
      pph23_rate: '0.02',
    },
  }),
);
const term = must(
  await api.POST('/api/v1/payment-terms', { body: { name: 'Net 30', net_days: 30 } }),
);
const customer = must(
  await api.POST('/api/v1/customers', {
    body: {
      code: 'PLG-01',
      name: 'PT Pelanggan Contoh',
      npwp: '0012345678901000',
      billing_address: 'Jl. Pelanggan 2, Jakarta',
      payment_term_id: term.id,
      withholds_pph23: true,
    },
  }),
);
const vendor = must(
  await api.POST('/api/v1/vendors', {
    body: {
      code: 'VDR-01',
      name: 'CV Vendor Contoh',
      vendor_type: 'COMPANY',
      npwp: '0098765432109000',
      is_pkp: true,
      payment_term_id: term.id,
    },
  }),
);
for (const [code, name] of [
  ['JSA-01', 'Jasa Pengamanan'],
  ['JSA-02', 'Jasa Kebersihan'],
] as const) {
  must(
    await api.POST('/api/v1/items', {
      body: {
        code,
        name,
        unit: 'Orang',
        revenue_account_id: account(freshChart ? '4101' : firstRevenue()),
        default_tax_code_id: code === 'JSA-01' ? service.id : ppn.id,
      },
    }),
  );
}
function firstRevenue() {
  const code = process.env.ERP_WALK_REVENUE;
  if (code === undefined) throw new Error('Isi ERP_WALK_REVENUE dengan kode Akun pendapatan');
  return code;
}

const roles = must(await api.GET('/api/v1/roles')).items;
if (!roles.some((role) => role.name === 'Staf Pembelian')) {
  must(
    await api.POST('/api/v1/roles', {
      body: {
        name: 'Staf Pembelian',
        permissions: [
          'vendor.create',
          'vendor.read',
          'vendor.update',
          'item.read',
          'payment_term.read',
          'ap_bill.create',
          'ap_bill.read',
          'ap_bill.submit',
          'vendor_deposit.create',
          'vendor_deposit.read',
          'vendor_deposit.submit',
        ],
      },
    }),
  );
}
if (!roles.some((role) => role.name === 'Penyetuju Faktur')) {
  must(
    await api.POST('/api/v1/roles', {
      body: {
        name: 'Penyetuju Faktur',
        permissions: ['sales_invoice.read', 'sales_invoice.approve'],
      },
    }),
  );
}
const allRoles = must(await api.GET('/api/v1/roles')).items;
for (const user of [users.pengaju, users.akuntan, users.pemeriksa, users.pimpinan]) {
  const created = must(
    await api.POST('/api/v1/users', {
      body: {
        email: user.email,
        name: user.name,
        role_ids: user.roles.map((name) => {
          const role = allRoles.find((item) => item.name === name);
          if (role === undefined) throw new Error(`Role ${name} tidak ada`);
          return role.id;
        }),
      },
    }),
  );
  // The temporary password has to be changed before anything else.
  const own = await signIn(user.email, created.temporary_password);
  must(
    await own.PUT('/api/v1/me/password', {
      body: { current_password: created.temporary_password, new_password: password },
    }),
  );
}

if (freshChart) {
  const receivable = must(
    await api.POST('/api/v1/opening-receivables', {
      body: {
        document_date: goLive,
        lines: [
          {
            customer_id: customer.id,
            invoice_number: 'LAMA-001',
            invoice_date: goLive,
            due_date: goLive,
            outstanding_amount: '5000000',
          },
        ],
      },
    }),
  );
  const payable = must(
    await api.POST('/api/v1/opening-payables', {
      body: {
        document_date: goLive,
        lines: [
          {
            vendor_id: vendor.id,
            vendor_bill_number: 'TGH-LAMA-001',
            bill_date: goLive,
            due_date: goLive,
            outstanding_amount: '2000000',
          },
        ],
      },
    }),
  );
  const journal = must(
    await api.POST('/api/v1/manual-journals', {
      body: {
        journal_date: goLive,
        description: 'Saldo awal kas, bank, dan modal',
        lines: [
          { account_id: account('1101'), side: 'DEBIT', amount: '5000000' },
          { account_id: account('1102'), side: 'DEBIT', amount: '100000000' },
          { account_id: account('3101'), side: 'CREDIT', amount: '105000000' },
        ],
      },
    }),
  );
  {
    const path = { openingReceivableId: receivable.id };
    const submitted = must(
      await api.POST('/api/v1/opening-receivables/{openingReceivableId}/submit', {
        params: { path },
        body: { version: receivable.version },
      }),
    );
    must(
      await api.POST('/api/v1/opening-receivables/{openingReceivableId}/post', {
        params: { path },
        body: { version: submitted.version },
      }),
    );
  }
  {
    const path = { openingPayableId: payable.id };
    const submitted = must(
      await api.POST('/api/v1/opening-payables/{openingPayableId}/submit', {
        params: { path },
        body: { version: payable.version },
      }),
    );
    must(
      await api.POST('/api/v1/opening-payables/{openingPayableId}/post', {
        params: { path },
        body: { version: submitted.version },
      }),
    );
  }
  {
    const path = { manualJournalId: journal.id };
    const submitted = must(
      await api.POST('/api/v1/manual-journals/{manualJournalId}/submit', {
        params: { path },
        body: { version: journal.version },
      }),
    );
    must(
      await api.POST('/api/v1/manual-journals/{manualJournalId}/post', {
        params: { path },
        body: { version: submitted.version },
      }),
    );
  }
}
console.log(
  `Data awal masuk. User: ${Object.values(users)
    .map((user) => user.email)
    .join(', ')} (password ${password}).`,
);
